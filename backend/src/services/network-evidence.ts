/**
 * Evidência de rede para bugs: só as chamadas que FALHARAM, com status, tempo, cabeçalhos principais e um trecho do
 * corpo — sem token, senha ou dados pessoais. Também gera um mini-HAR (abre no Chrome DevTools → Network → Import HAR).
 */
import type { Response } from "playwright";

export interface NetFailure {
  method: string;
  url: string;
  status: number;
  statusText?: string;
  durationMs?: number;
  at?: string; // ISO
  resourceType?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  requestBody?: string;
  responseBody?: string;
}

const REQ_KEEP = new Set(["accept", "content-type", "origin", "referer", "user-agent", "x-requested-with"]);
const RES_KEEP = new Set(["content-type", "content-length", "cache-control", "date", "server", "x-request-id", "x-correlation-id", "www-authenticate", "retry-after", "location", "access-control-allow-origin"]);
const SECRET_HEADER = /^(authorization|cookie|set-cookie|x-api-key|x-auth-token|x-csrf-token|proxy-authorization)$/i;
const SECRET_KEY = "password|senha|passwd|pwd|token|access_token|refresh_token|id_token|authorization|secret|api[_-]?key|cpf|cnpj|rg|card|cartao|cartão|cvv|cvc";

export function redactHeaders(h: Record<string, string> | undefined, kind: "request" | "response"): Record<string, string> {
  const keep = kind === "request" ? REQ_KEEP : RES_KEEP;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h || {})) {
    const key = k.toLowerCase();
    if (SECRET_HEADER.test(key)) {
      if (kind === "request") out[key] = "[oculto]"; // mostra que existia, sem o valor
      continue;
    }
    if (keep.has(key)) out[key] = String(v).slice(0, 200);
  }
  return out;
}

/** Tira segredos e dados pessoais e corta o tamanho do texto de uma requisição/resposta. */
export function redactBody(text: string | null | undefined, max = 600): string {
  let t = String(text ?? "");
  if (!t) return "";
  t = t.replace(new RegExp(`("(?:${SECRET_KEY})"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|[^,}\\s]+)`, "gi"), '$1"[oculto]"');
  t = t.replace(new RegExp(`((?:${SECRET_KEY})=)[^&\\s]+`, "gi"), "$1[oculto]");
  t = t.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer [oculto]");
  t = t.replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[jwt oculto]");
  t = t.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[cpf oculto]");
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail oculto]");
  t = t.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
}

export function isRelevantFailure(status: number, resourceType: string): boolean {
  if (status < 400) return false;
  if (status >= 500) return true;
  return resourceType === "xhr" || resourceType === "fetch" || resourceType === "document";
}

/** Lê os detalhes de uma resposta com falha. Nunca lança erro: no pior caso devolve só o básico. */
export async function captureFailure(res: Response, startedAt?: number): Promise<NetFailure> {
  const req = res.request();
  const base: NetFailure = {
    method: req.method(),
    url: res.url().split("#")[0],
    status: res.status(),
    statusText: res.statusText(),
    resourceType: req.resourceType(),
    at: new Date().toISOString(),
  };
  try {
    const t = req.timing();
    if (t && t.responseEnd > 0) base.durationMs = Math.round(t.responseEnd);
    else if (startedAt) base.durationMs = Date.now() - startedAt;
  } catch {}
  try {
    base.requestHeaders = redactHeaders(await req.allHeaders(), "request");
    base.responseHeaders = redactHeaders(await res.allHeaders(), "response");
  } catch {}
  try {
    const post = req.postData();
    if (post) base.requestBody = redactBody(post, 400);
  } catch {}
  try {
    const ct = (base.responseHeaders?.["content-type"] || "").toLowerCase();
    if (!ct || /json|text|xml|html|javascript/.test(ct)) {
      const body = await Promise.race([res.text(), new Promise<string>((r) => setTimeout(() => r(""), 1500))]);
      const red = redactBody(body, 600);
      if (red) base.responseBody = red;
    }
  } catch {}
  return base;
}

function pathOf(u: string): string {
  try {
    const x = new URL(u);
    return x.pathname + x.search;
  } catch {
    return u;
  }
}

/** Texto curto para a descrição do bug. */
export function describeFailures(fs: NetFailure[], max = 3): string[] {
  const out: string[] = [];
  for (const f of fs.slice(0, max)) {
    const lines = [`${f.method} ${pathOf(f.url)} → HTTP ${f.status}${f.statusText ? " " + f.statusText : ""}${f.durationMs ? `, ${f.durationMs} ms` : ""}`];
    const rid = f.responseHeaders?.["x-request-id"] || f.responseHeaders?.["x-correlation-id"];
    if (rid) lines.push(`  id da requisição (peça ao dev para buscar no log): ${rid}`);
    if (f.requestBody) lines.push(`  enviado: ${f.requestBody}`);
    if (f.responseBody) lines.push(`  resposta: ${f.responseBody}`);
    out.push(lines.join("\n"));
  }
  return out;
}

/** HAR 1.2 só com as chamadas que falharam. */
export function toHar(fs: NetFailure[]): object {
  const hdr = (h?: Record<string, string>) => Object.entries(h || {}).map(([name, value]) => ({ name, value }));
  return {
    log: {
      version: "1.2",
      creator: { name: "QA Autopilot", version: "1.0" },
      entries: fs.map((f) => ({
        startedDateTime: f.at || new Date().toISOString(),
        time: f.durationMs || 0,
        request: {
          method: f.method,
          url: f.url,
          httpVersion: "HTTP/1.1",
          headers: hdr(f.requestHeaders),
          queryString: [],
          cookies: [],
          headersSize: -1,
          bodySize: -1,
          ...(f.requestBody ? { postData: { mimeType: f.requestHeaders?.["content-type"] || "text/plain", text: f.requestBody } } : {}),
        },
        response: {
          status: f.status,
          statusText: f.statusText || "",
          httpVersion: "HTTP/1.1",
          headers: hdr(f.responseHeaders),
          cookies: [],
          content: { size: (f.responseBody || "").length, mimeType: f.responseHeaders?.["content-type"] || "text/plain", text: f.responseBody || "" },
          redirectURL: f.responseHeaders?.location || "",
          headersSize: -1,
          bodySize: -1,
        },
        cache: {},
        timings: { send: 0, wait: f.durationMs || 0, receive: 0 },
      })),
    },
  };
}
