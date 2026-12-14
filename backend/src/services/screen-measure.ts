/**
 * "Medições da tela": o que a tela RECEBEU durante a execução, sem precisar abrir o DevTools.
 * Guarda as chamadas de dados (fetch/XHR), decodifica parâmetros em base64 (texto que começa com "eyJ" é JSON em base64)
 * e destaca o valor que MUDA de um passo para o outro — normalmente é o suspeito.
 *
 * Privacidade: os corpos das respostas ficam só na memória durante a execução; o que é guardado é a lista de chamadas
 * (método, endereço sem segredos, status) e os parâmetros decodificados, com valores sensíveis mascarados.
 */
export interface MeasureCall {
  method: string;
  /** endereço já sem segredos na query */
  url: string;
  status: number;
  /** só na memória, para decodificar; nunca é gravado */
  body?: string;
}

export interface DecodedParam {
  /** "GET /config" */
  call: string;
  /** onde o texto estava: caminho dentro do JSON (ex.: "items[3].link") ou "url" */
  where: string;
  /** nome legível do item, ex.: "18 - ART e responsável técnico" */
  label?: string;
  fields: Record<string, string>;
}

export interface MeasureChange {
  key: string;
  from: string;
  to: string;
  fromLabel?: string;
  toLabel?: string;
  where: string;
}

export interface Measure {
  calls: { method: string; path: string; status: number }[];
  decoded: DecodedParam[];
  changes: MeasureChange[];
}

const SENSITIVE = /(senha|password|passwd|token|secret|authorization|api[_-]?key|access[_-]?key|jwt|cpf|cnpj|e-?mail|telefone|phone)/i;
const B64JSON = /^eyJ[A-Za-z0-9_\-+/]{6,}={0,2}$/;
const LABEL_NUM = ["passo", "step", "ordem", "order", "etapa", "stage", "index", "id"];
const LABEL_TXT = ["descricao", "descrição", "description", "nome", "name", "title", "titulo", "título", "label", "text", "texto"];
const MAX_CALLS = 40;
const MAX_DECODED = 60;
const MAX_CHANGES = 10;

const clip = (s: string, n = 80) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Mascara valores sensíveis na query (token, senha, CPF, CNPJ, e-mail…). */
export function sanitizeUrl(raw: string): string {
  try {
    const u = new URL(raw, "http://x");
    const abs = /^https?:/i.test(raw);
    for (const k of [...u.searchParams.keys()]) if (SENSITIVE.test(k)) u.searchParams.set(k, "***");
    return abs ? u.toString() : u.pathname + u.search;
  } catch {
    return raw.split("?")[0];
  }
}

export function pathOnly(url: string): string {
  try {
    const u = new URL(url, "http://x");
    return u.pathname + (u.search ? u.search : "");
  } catch {
    return url;
  }
}

/** Decodifica "eyJ…" (base64 ou base64url) para um objeto JSON; null se não for. */
export function decodeBase64Json(s: string): Record<string, unknown> | null {
  const t = String(s || "").trim();
  if (!B64JSON.test(t)) return null;
  try {
    const b64 = t.replace(/-/g, "+").replace(/_/g, "/");
    const txt = Buffer.from(b64, "base64").toString("utf8");
    const v = JSON.parse(txt);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function flatten(obj: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE.test(k)) { out[k] = "***"; continue; }
    if (v === null || v === undefined) out[k] = "null";
    else if (Array.isArray(v)) out[k] = clip(v.every((x) => x === null || typeof x !== "object") ? v.join(", ") : JSON.stringify(v));
    else if (typeof v === "object") out[k] = clip(JSON.stringify(v));
    else out[k] = clip(String(v));
  }
  return out;
}

/** O último trecho de um endereço ("/a/b/eyJ…") ou o próprio texto. */
function tokenOf(v: string): string {
  const s = v.trim().split("?")[0];
  return s.includes("/") ? s.split("/").pop() || "" : s;
}

function labelOf(parent: Record<string, unknown>): string | undefined {
  const pick = (keys: string[]) => {
    for (const k of Object.keys(parent)) if (keys.includes(k.toLowerCase()) && parent[k] !== null && typeof parent[k] !== "object") return String(parent[k]);
    return undefined;
  };
  const n = pick(LABEL_NUM);
  const t = pick(LABEL_TXT);
  if (n && t) return clip(`${n} - ${t}`, 60);
  return n || t ? clip((n || t) as string, 60) : undefined;
}

function walk(node: unknown, path: string, parent: Record<string, unknown> | null, call: string, out: DecodedParam[], budget: { n: number }): void {
  if (budget.n-- <= 0 || out.length >= MAX_DECODED) return;
  if (typeof node === "string") {
    const dec = decodeBase64Json(tokenOf(node));
    if (dec) out.push({ call, where: path, label: parent ? labelOf(parent) : undefined, fields: flatten(dec) });
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((x, i) => walk(x, `${path}[${i}]`, null, call, out, budget));
    return;
  }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) walk(v, path ? `${path}.${k}` : k, o, call, out, budget);
  }
}

/** Parâmetros em base64 que aparecem no próprio endereço (caminho ou query). */
function fromUrl(c: MeasureCall, out: DecodedParam[]): void {
  try {
    const u = new URL(c.url, "http://x");
    const parts = [...u.pathname.split("/"), ...[...u.searchParams.values()]];
    for (const p of parts) {
      const dec = decodeBase64Json(p);
      if (dec && out.length < MAX_DECODED) out.push({ call: `${c.method} ${u.pathname}`, where: "url", fields: flatten(dec) });
    }
  } catch {
    /* endereço estranho: ignora */
  }
}

/** Compara itens vizinhos do mesmo grupo (ex.: passos da barra): o que muda entre eles. */
export function findChanges(decoded: DecodedParam[]): MeasureChange[] {
  const groups = new Map<string, DecodedParam[]>();
  for (const d of decoded) {
    if (!/\[\d+\]/.test(d.where)) continue;
    const g = `${d.call}|${d.where.replace(/\[\d+\]/g, "[]")}`;
    groups.set(g, [...(groups.get(g) || []), d]);
  }
  const changes: MeasureChange[] = [];
  for (const [, items] of groups) {
    for (let i = 1; i < items.length; i++) {
      const a = items[i - 1];
      const b = items[i];
      for (const k of Object.keys(b.fields)) {
        if (k in a.fields && a.fields[k] !== b.fields[k] && changes.length < MAX_CHANGES) {
          changes.push({ key: k, from: a.fields[k], to: b.fields[k], fromLabel: a.label, toLabel: b.label, where: b.where.replace(/\[\d+\]/g, "[]") });
        }
      }
    }
  }
  return changes;
}

export function collectMeasure(calls: MeasureCall[] | undefined | null): Measure | null {
  const list = (calls || []).filter((c) => c && c.url);
  if (!list.length) return null;
  const decoded: DecodedParam[] = [];
  const seen = new Set<string>();
  const summary: Measure["calls"] = [];
  for (const c of list) {
    const path = pathOnly(sanitizeUrl(c.url)); // defesa em dobro: mesmo que a URL chegue sem máscara
    const key = `${c.method} ${path}`;
    const callName = `${c.method} ${path.split("?")[0]}`;
    if (!seen.has(key) && summary.length < MAX_CALLS) {
      seen.add(key);
      summary.push({ method: c.method, path, status: c.status });
    }
    fromUrl(c, decoded);
    if (c.body) {
      try {
        walk(JSON.parse(c.body), "", null, callName, decoded, { n: 5000 });
      } catch {
        /* resposta que não é JSON */
      }
    }
  }
  return { calls: summary, decoded, changes: findChanges(decoded) };
}

/** Lê uma resposta do Playwright (fetch/XHR bem-sucedido) e guarda só o que a medição precisa. */
export async function captureCall(res: {
  status(): number;
  url(): string;
  request(): { method(): string; resourceType(): string };
  headers(): Record<string, string>;
  text(): Promise<string>;
}): Promise<MeasureCall | null> {
  const rt = res.request().resourceType();
  if ((rt !== "fetch" && rt !== "xhr") || res.status() >= 400) return null;
  const call: MeasureCall = { method: res.request().method(), url: sanitizeUrl(res.url()), status: res.status() };
  const h = res.headers() || {};
  const type = String(h["content-type"] || "");
  const size = Number(h["content-length"] || 0);
  if (/json/i.test(type) && size < 300_000) {
    try {
      call.body = (await res.text()).slice(0, 300_000);
    } catch {
      /* corpo indisponível (redirecionamento, aba fechada): segue só com a chamada */
    }
  }
  return call;
}

/** Texto curto para o bug: só aparece quando houve parâmetro decodificado. */
export function measureSection(m: Measure | null | undefined): string | null {
  if (!m || !m.decoded.length) return null;
  const rows = m.decoded.slice(0, 8).map((d) => `  - ${d.label || d.where}: ${Object.entries(d.fields).slice(0, 5).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  const more = m.decoded.length > 8 ? [`  - … e mais ${m.decoded.length - 8}`] : [];
  const ch = m.changes.slice(0, 3).map((c) => `  - ${c.key}: ${c.from} → ${c.to}${c.fromLabel || c.toLabel ? ` (de “${c.fromLabel || "?"}” para “${c.toLabel || "?"}”)` : ""}`);
  return `MEDIÇÕES DA TELA (parâmetros que a tela recebeu, decodificados)\n${[...rows, ...more].join("\n")}${ch.length ? `\nMuda entre os passos (pode ser o ponto da divergência):\n${ch.join("\n")}` : ""}`;
}
