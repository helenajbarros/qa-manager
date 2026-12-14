import fs from "fs";
import path from "path";
import { collectMeasure, decodeBase64Json, DecodedParam, MeasureCall, sanitizeUrl } from "./screen-measure";

/**
 * Registro de rede e console de uma execução, para qualquer projeto: o que a tela pediu e recebeu (como a aba Network do DevTools).
 *
 * Privacidade: segredos (token, senha, chave, JWT) e dados pessoais comuns (CPF, CNPJ, e-mail, telefone) saem mascarados;
 * o arquivo fica em uploads/.network (pasta oculta que o servidor NÃO serve) e só é entregue por rota com login.
 * Nada disso vai para o Drive, o QA Manager ou o ClickUp.
 */
export interface NetEntry {
  n: number;
  method: string;
  url: string;
  status: number;
  /** document, fetch, xhr, script, stylesheet, image… */
  type: string;
  ms?: number;
  size?: number;
  contentType?: string;
  reqBody?: string;
  body?: string;
  bodyCut?: boolean;
  /** erro de rede (status 0) */
  error?: string;
  decoded?: DecodedParam[];
}

export interface NetLog {
  savedAt: string;
  pageUrl?: string;
  entries: NetEntry[];
  console: string[];
  /** passou do limite de chamadas guardadas */
  cut?: boolean;
}

export const MAX_ENTRIES = 150;
export const MAX_BODIES = 60;
const BODY_CAP = 20_000;
const REQ_CAP = 4_000;
const RAW_CAP = 100_000;

const SENSITIVE = /(senha|password|passwd|token|secret|authorization|api[_-]?key|access[_-]?key|jwt|cpf|cnpj|e-?mail|telefone|phone|cartao|card)/i;
const JWT_WHOLE = /^eyJ[\w-]+\.[\w-]+\.[\w-]*$/;
const JWT_IN_TEXT = /eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g;

function clipText(s: string, n: number): { text: string; cut: boolean } {
  return s.length > n ? { text: s.slice(0, n) + "\n… (cortado)", cut: true } : { text: s, cut: false };
}

function maskValue(v: unknown, depth = 0): unknown {
  if (depth > 12) return "…";
  if (typeof v === "string") return JWT_WHOLE.test(v) ? "***jwt***" : v;
  if (Array.isArray(v)) return v.map((x) => maskValue(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = SENSITIVE.test(k) ? "***" : maskValue(val, depth + 1);
    return out;
  }
  return v;
}

/** Mascara um corpo (JSON, formulário ou texto) e limita o tamanho. */
export function maskBody(raw: string | null | undefined, contentType = "", cap = BODY_CAP): { text: string; cut: boolean } {
  const t = String(raw ?? "").slice(0, RAW_CAP);
  if (!t) return { text: "", cut: false };
  if (/json/i.test(contentType) || /^\s*[\[{]/.test(t)) {
    try {
      return clipText(JSON.stringify(maskValue(JSON.parse(t)), null, 2), cap);
    } catch {
      /* não é JSON de verdade: cai para texto */
    }
  }
  if (/x-www-form-urlencoded/i.test(contentType) || /^[\w%.\-]+=[^\s]*(&[\w%.\-]+=[^\s]*)*$/.test(t)) {
    const masked = t.split("&").map((p) => {
      const i = p.indexOf("=");
      return i > 0 && SENSITIVE.test(decodeURIComponent(p.slice(0, i).replace(/\+/g, " "))) ? `${p.slice(0, i)}=***` : p;
    }).join("&");
    return clipText(masked.replace(JWT_IN_TEXT, "***jwt***"), cap);
  }
  return clipText(t.replace(JWT_IN_TEXT, "***jwt***"), cap);
}

type PwResponse = {
  status(): number;
  url(): string;
  request(): { method(): string; resourceType(): string; postData?(): string | null; timing?(): { responseEnd?: number } };
  headers(): Record<string, string>;
  text(): Promise<string>;
};

const TEXTUAL = /json|text|xml|x-www-form-urlencoded|javascript/i;

/** Lê uma resposta do Playwright e guarda o que importa (corpo bruto só na memória até `finalizeLog`). */
export async function captureEntry(res: PwResponse, n: number, wantBody: boolean): Promise<NetEntry> {
  const req = res.request();
  const type = req.resourceType();
  const h = res.headers() || {};
  const contentType = String(h["content-type"] || "").split(";")[0];
  const size = Number(h["content-length"] || 0) || undefined;
  const entry: NetEntry = { n, method: req.method(), url: sanitizeUrl(res.url()), status: res.status(), type, contentType: contentType || undefined, size };
  try {
    const end = req.timing?.()?.responseEnd;
    if (typeof end === "number" && end > 0) entry.ms = Math.round(end);
  } catch {
    /* sem tempo */
  }
  try {
    const post = req.postData?.();
    if (post) entry.reqBody = maskBody(post, String((req as any).headers?.()["content-type"] || ""), REQ_CAP).text;
  } catch {
    /* sem corpo da requisição */
  }
  if (wantBody && (type === "fetch" || type === "xhr") && TEXTUAL.test(contentType) && (size ?? 0) < 1_000_000) {
    try {
      // chamada que não termina (long-poll, streaming) não pode segurar o teste: espera no máximo 3 s pelo corpo
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("tempo esgotado")), 3000); });
      try {
        entry.body = (await Promise.race([res.text(), limit])).slice(0, RAW_CAP);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      /* corpo indisponível (redirecionamento, aba fechada) */
    }
  }
  return entry;
}

export function failedEntry(n: number, method: string, url: string, type: string, error: string): NetEntry {
  return { n, method, url: sanitizeUrl(url), status: 0, type, error: String(error || "falha de rede").slice(0, 200) };
}

export const isDataOk = (e: NetEntry): boolean => (e.type === "fetch" || e.type === "xhr") && e.status > 0 && e.status < 400;
export const toMeasureCall = (e: NetEntry): MeasureCall => ({ method: e.method, url: e.url, status: e.status, body: e.body });

/** Mascara os corpos, decodifica base64 de cada chamada e devolve o que será gravado. */
export function finalizeLog(entries: NetEntry[]): NetEntry[] {
  return [...entries]
    .sort((a, b) => a.n - b.n)
    .slice(0, MAX_ENTRIES)
    .map((e) => {
      const { body: raw, ...rest } = e;
      const out: NetEntry = { ...rest };
      if (raw) {
        const decoded = collectMeasure([{ method: e.method, url: e.url, status: e.status, body: raw }])?.decoded || [];
        if (decoded.length) out.decoded = decoded.slice(0, 20);
        const m = maskBody(raw, e.contentType || "");
        out.body = m.text;
        if (m.cut) out.bodyCut = true;
      } else if (/eyJ/.test(e.url)) {
        const decoded = collectMeasure([{ method: e.method, url: e.url, status: e.status }])?.decoded || [];
        if (decoded.length) out.decoded = decoded.slice(0, 20);
      }
      return out;
    });
}

// ---------- gravação em disco ----------

const dir = (): string => process.env.NETWORK_LOG_DIR || path.join(__dirname, "..", "..", "uploads", ".network");
const safeId = (id: string) => /^[\w-]{6,64}$/.test(id);

/** "failed" (padrão): só execuções que falharam · "all": todas · "off": nunca. */
export function networkLogMode(): "all" | "failed" | "off" {
  const v = String(process.env.NETWORK_LOG || "failed").toLowerCase();
  return v === "all" || v === "off" ? v : "failed";
}

const keepDays = (): number => {
  const n = Number(process.env.NETWORK_LOG_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 14;
};

let lastPrune = 0;
function prune(): void {
  const now = Date.now();
  if (now - lastPrune < 3_600_000) return;
  lastPrune = now;
  try {
    const limit = now - keepDays() * 86_400_000;
    for (const f of fs.readdirSync(dir())) {
      const p = path.join(dir(), f);
      try {
        if (fs.statSync(p).mtimeMs < limit) fs.unlinkSync(p);
      } catch {
        /* arquivo some enquanto lemos: ignora */
      }
    }
  } catch {
    /* pasta ainda não existe */
  }
}

export function saveNetworkLog(executionId: string, log: NetLog): boolean {
  if (!safeId(executionId)) return false;
  try {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(path.join(dir(), `${executionId}.json`), JSON.stringify(log));
    prune();
    return true;
  } catch {
    return false; // sem registro de rede o teste segue normalmente
  }
}

export function loadNetworkLog(executionId: string): NetLog | null {
  if (!safeId(executionId)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(dir(), `${executionId}.json`), "utf8")) as NetLog;
  } catch {
    return null;
  }
}

export { decodeBase64Json };
