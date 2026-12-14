/**
 * Diz ONDE o teste falhou, em português: em que passo, em que tela e o que aconteceu naquele ponto
 * ("passo 2 de 3 — Clicar em 'Novo Integrante' na tela /usuarios: a API respondeu HTTP 400").
 * É uma leitura do texto do erro + passos do caso; quando não dá para ter certeza, diz o que sabe e não inventa.
 */
export interface WhereInput {
  title: string;
  steps: { action?: string; expected?: string }[];
  error?: string;
  startPath?: string | null;
}
export interface Where {
  step?: number;
  total: number;
  action?: string;
  screen?: string;
  text: string;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const pathIn = (s: string): string | undefined => (s.match(/(?:^|[\s"'(])((?:#)?\/[A-Za-z0-9_\-./]{1,60})/) || [])[1];

function pickStep(steps: { action?: string; expected?: string }[], error: string): number | undefined {
  if (!steps.length) return undefined;
  const e = error.toLowerCase();
  // 1) "Resultado esperado não ocorreu: <texto>": o passo cujo esperado cita esse texto
  const m = error.match(/Resultado esperado n[ãa]o ocorreu:\s*([^\n]+)/i);
  if (m) {
    const needle = m[1].toLowerCase().replace(/[“”"']/g, "").trim().slice(0, 40);
    const i = steps.findIndex((s) => needle && String(s.expected || "").toLowerCase().replace(/[“”"']/g, "").includes(needle.slice(0, 20)));
    if (i >= 0) return i;
  }
  // 2) o erro cita um texto/botão que o robô não achou: o passo que fala desse texto
  const q = error.match(/(?:getByText|getByRole|has-text|text=)\(?["']([^"']{2,60})["']/i) || error.match(/waiting for [^\n]*?["“]([^"”]{2,60})["”]/i);
  if (q) {
    const t = q[1].toLowerCase();
    const i = steps.findIndex((s) => String(s.action || "").toLowerCase().includes(t));
    if (i >= 0) return i;
  }
  // 3) erro de API/JS aparece depois de uma ação: o último passo que age (clicar, preencher, selecionar…)
  if (/http\s+\d{3}|erro js|typeerror|referenceerror|cannot read/.test(e)) {
    for (let i = steps.length - 1; i >= 0; i--) if (/^(clicar|preencher|selecionar|marcar|acessar|digitar|abrir|enviar)/i.test(String(steps[i].action || "").trim())) return i;
  }
  return steps.length - 1;
}

function whatHappened(error: string): string {
  const http = error.match(/HTTP\s+(\d{3})\s+em\s+(\S+)/i);
  if (http) {
    let ep = http[2];
    try { ep = new URL(ep).pathname.replace(/^\/api\/v\d+/, ""); } catch { /* usa como veio */ }
    return `a chamada à API ${ep} respondeu com erro HTTP ${http[1]}`;
  }
  const js = error.match(/Erro JS:\s*([^\n|]+)/i);
  if (js) return `a página gerou um erro de JavaScript (${clip(js[1].trim(), 90)})`;
  if (/Resultado esperado n[ãa]o ocorreu/i.test(error)) return `o resultado esperado não apareceu (${clip((error.match(/ocorreu:\s*([^\n]+)/i) || [])[1] || "", 100)})`;
  if (/timeout|locator\./i.test(error)) return "o robô não encontrou ou não conseguiu usar o elemento (tempo esgotado)";
  if (/acessibilidade|aria-|color-contrast|image-alt/i.test(error)) return "foram achados problemas de acessibilidade nesta tela";
  return clip(error.replace(/\s+/g, " ").trim(), 140) || "o teste falhou";
}

export function describeWhere(input: WhereInput): Where {
  const steps = (input.steps || []).filter((s) => s && (s.action || s.expected));
  const error = String(input.error || "");
  const idx = pickStep(steps, error);
  const action = idx != null ? String(steps[idx].action || "").trim() : undefined;
  // tela: último "Acessar /x" até o passo, senão o caminho do título ("Tela /usuarios — …"), senão a tela inicial do caso
  let screen: string | undefined;
  if (idx != null) for (let i = idx; i >= 0 && !screen; i--) if (/^acessar/i.test(String(steps[i].action || ""))) screen = pathIn(String(steps[i].action));
  screen = screen || pathIn(input.title) || (input.startPath || undefined) || undefined;
  const what = whatHappened(error);
  const where = idx != null ? `no passo ${idx + 1} de ${steps.length}${action ? ` — ${clip(action, 90)}` : ""}` : "durante o teste";
  const before = idx != null && idx > 0 ? ` Os passos 1${idx > 1 ? `–${idx}` : ""} funcionaram.` : "";
  return {
    step: idx != null ? idx + 1 : undefined,
    total: steps.length,
    action,
    screen,
    text: `Aconteceu ${where}${screen ? `, na tela ${screen}` : ""}: ${what}.${before}`,
  };
}
