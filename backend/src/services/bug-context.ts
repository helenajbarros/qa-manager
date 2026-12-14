/** Contexto do teste para o bug: perfil/login usado e a massa de dados que foi digitada (lida do script que rodou). */
import { looksLikeTestEnv } from "./spec-host";

export interface UsedField {
  field: string;
  value: string;
  secret?: boolean;
}

const STR = `"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'`;
const SECRET = /senha|password|passwd|pwd|token|cvv|cvc/i;

function lit(s: string): string {
  try {
    if (s.startsWith('"')) return JSON.parse(s);
    return s.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  } catch {
    return s.slice(1, -1);
  }
}

/** Nome legível do campo a partir do seletor / rótulo usado no script. */
export function fieldName(raw: string): string {
  const expr = raw.replace(/\\"/g, '"').replace(/\\'/g, "'"); // aspas escapadas dentro do texto do seletor
  const label = expr.match(new RegExp(`getByLabel\\(\\s*(${STR})`));
  if (label) return lit(label[1]).replace(/[*:]+\s*$/g, "").trim();
  const ph = expr.match(/placeholder[*^]?=["']?([^"'\]]+)/i);
  if (ph) return ph[1].trim();
  const nm = expr.match(/\[name=["']?([^"'\]]+)["']?\]/i) || expr.match(/\bname=["']?([\w.-]+)/i);
  if (nm) return nm[1];
  const id = expr.match(/#([\w-]+)/);
  if (id) return id[1];
  const aria = expr.match(/aria-label=["']?([^"'\]]+)/i);
  if (aria) return aria[1].trim();
  const sel = expr.match(new RegExp(`locator\\(\\s*(${STR})`));
  return sel ? lit(sel[1]).slice(0, 40) : "campo";
}

/** Valores preenchidos pelo script (page.fill, locator().fill, getByLabel().fill, selectOption). Na ordem em que aparecem, sem repetir. */
export function extractTestData(script: string | null | undefined): UsedField[] {
  const out: UsedField[] = [];
  const seen = new Set<string>();
  const push = (field: string, value: string) => {
    if (value === "" || /^__/.test(value)) return;
    const key = `${field}=${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ field, value, secret: SECRET.test(field) });
  };
  const direct = new RegExp(`page\\.(?:fill|selectOption)\\(\\s*(${STR})\\s*,\\s*(${STR})\\s*\\)`, "g");
  const chained = new RegExp(`await\\s+(.+?)\\.(?:fill|selectOption)\\(\\s*(${STR})\\s*\\)`, "g");
  for (const line of String(script || "").split("\n")) {
    let m: RegExpExecArray | null;
    direct.lastIndex = 0;
    while ((m = direct.exec(line))) push(fieldName(`locator(${m[1]})`), lit(m[2]));
    chained.lastIndex = 0;
    while ((m = chained.exec(line))) if (!/^page$/.test(m[1])) push(fieldName(m[1]), lit(m[2]));
  }
  return out.slice(0, 40);
}

/** Mostrar a senha nos bugs? BUG_SHOW_PASSWORD=true/false força; sem a variável, só em endereço de teste/homologação. */
export function showPasswordInBugs(baseUrl?: string | null): boolean {
  const v = String(process.env.BUG_SHOW_PASSWORD ?? "").toLowerCase();
  if (v === "true") return true;
  if (v === "false") return false;
  return looksLikeTestEnv(String(baseUrl || ""));
}

export interface BugAccess {
  profile?: string;
  username?: string;
  password?: string | null; // já decidido: null = ocultar
}

export function accessLines(a?: BugAccess | null, data?: UsedField[], showSecrets = false): string[] {
  const out: string[] = [];
  if (a?.profile) out.push(`Perfil usado no teste: ${a.profile}`);
  if (a?.username) out.push(`Login: ${a.username}`);
  if (a?.username) out.push(`Senha: ${a.password ? a.password : "oculta (em homologação, BUG_SHOW_PASSWORD=true mostra)"}`);
  for (const d of data || []) out.push(`${d.field}: ${d.secret && !showSecrets ? "••••••" : d.value}`);
  return out;
}
