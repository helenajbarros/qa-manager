/**
 * "Cheiros" no texto da tela que quase sempre são bug — detectados SEM IA:
 * valores que vazaram do código (undefined, NaN, [object Object]), datas inválidas, variáveis de template
 * sem preencher, texto de exemplo, acentos quebrados, stack trace na tela e total zerado com itens listados.
 */
export interface Smell {
  kind: string;
  severity: "alto" | "médio" | "baixo";
  message: string;
  evidence: string;
}

const snippet = (text: string, idx: number, len: number) =>
  text.slice(Math.max(0, idx - 30), Math.min(text.length, idx + len + 30)).replace(/\s+/g, " ").trim();

const RULES: { kind: string; severity: Smell["severity"]; re: RegExp; message: string }[] = [
  { kind: "undefined", severity: "alto", re: /(^|[\s>:(])(undefined|null)(?=[\s<.,;:)!]|$)/i, message: 'Aparece "undefined" ou "null" na tela (valor que vazou do código).' },
  { kind: "nan", severity: "alto", re: /\bNaN\b/, message: 'Aparece "NaN" na tela (conta com valor inválido).' },
  { kind: "object", severity: "alto", re: /\[object Object\]/, message: 'Aparece "[object Object]" na tela.' },
  { kind: "invalid-date", severity: "alto", re: /Invalid Date|Data inv[aá]lida|1970-01-01|31\/12\/1969|01\/01\/1970/i, message: "Data inválida ou data zero (1970) na tela." },
  { kind: "template", severity: "alto", re: /\{\{\s*[\w.]+\s*\}\}|\$\{[\w.]+\}|%[A-Za-z_]\w*%|\{%\s*\w+/, message: "Variável de template sem preencher (ex.: {{nome}})." },
  { kind: "lorem", severity: "baixo", re: /lorem ipsum|dolor sit amet/i, message: "Texto de exemplo (Lorem ipsum) em tela." },
  { kind: "mojibake", severity: "médio", re: /Ã[£§©¡³ªº‡µ]|Â[ ºª°]|�/, message: "Acentos quebrados (problema de codificação de caracteres)." },
  { kind: "stacktrace", severity: "alto", re: /(Traceback \(most recent|at [\w.$]+ \([^)]*:\d+:\d+\)|Exception in thread|NullPointerException|SQLSTATE|ORA-\d{4,5}|Stack trace:|Whoops!|Unhandled Runtime Error)/i, message: "Erro técnico (stack trace/SQL) exposto ao usuário." },
  { kind: "money-negative", severity: "médio", re: /R\$\s*-\s*\d|-R\$\s*\d/, message: "Valor monetário negativo na tela. Confira se é esperado (desconto/estorno) ou erro de conta." },
];

const MONEY = /R\$\s*([\d.]+,\d{2})/g;
const toNum = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

export function findSmells(text: string): Smell[] {
  const t = String(text || "").slice(0, 20000);
  const out: Smell[] = [];
  for (const r of RULES) {
    const m = t.match(r.re);
    if (m && m.index !== undefined) out.push({ kind: r.kind, severity: r.severity, message: r.message, evidence: snippet(t, m.index, m[0].length) });
  }
  // total zerado com itens de valor maior que zero listados
  const total = t.match(/(total|valor total|subtotal)[^\n\d-]{0,15}R\$\s*0,00/i);
  if (total && total.index !== undefined) {
    const others = [...t.matchAll(MONEY)].map((x) => toNum(x[1])).filter((n) => n > 0);
    if (others.length >= 1) out.push({ kind: "total-zero", severity: "alto", message: "O total está R$ 0,00 mas há itens com valor na tela. Confira o cálculo.", evidence: snippet(t, total.index, total[0].length) });
  }
  return out;
}

const TESTABLE = new Set(["undefined", "nan", "object", "invalid-date", "template", "mojibake", "stacktrace"]);

/** Regras testáveis (sem as que dependem de contexto), para exportadores de outras linguagens. */
export const testableSmellRules = (): { source: string; flags: string; message: string }[] =>
  RULES.filter((r) => TESTABLE.has(r.kind)).map((r) => ({ source: r.re.source, flags: r.re.flags, message: r.message }));

/** Teste de regressão que reabre a tela e confere que nenhum "cheiro" voltou a aparecer. */
export function smellScript(path: string): string {
  const checks = RULES.filter((r) => TESTABLE.has(r.kind)).map(
    (r) => `if (/${r.re.source}/${r.re.flags}.test(__t)) __achados.push(${JSON.stringify(r.message)});`
  );
  return [
    `await page.goto(BASE_URL + ${JSON.stringify(path)}, { waitUntil: 'domcontentloaded' });`,
    "await page.waitForLoadState('networkidle').catch(() => {});",
    "const __t = await page.evaluate(() => document.body ? document.body.innerText : '');",
    "const __achados = [];",
    ...checks,
    "await stepShot('Texto da tela conferido');",
    "expect(__achados.join(' | ')).toBe('');",
  ].join("\n");
}
