/**
 * Validação de segurança dos scripts de automação ANTES de executá-los.
 *
 * Contexto: o Executor roda o script do caso de teste com `new Function`,
 * dentro do processo do backend. Um script malicioso (ou gerado por uma IA
 * a partir de um texto manipulado — "prompt injection") poderia ler
 * `process.env` (JWT_SECRET, ANTHROPIC_API_KEY…) ou usar `require` pra rodar
 * comandos no servidor.
 *
 * Esta validação NÃO é um sandbox perfeito — a proteção de verdade é rodar o
 * backend num container sem segredos extras e com usuário sem privilégios
 * (ver README). Ela é uma camada extra que barra os caminhos óbvios:
 * `process`, `require`, `import()`, `eval`, `Function`, `constructor`,
 * `this` (que no escopo do `new Function` aponta para o objeto global),
 * acesso a propriedades por texto (`obj["constructor"]`) etc.
 *
 * Os textos entre aspas (valores digitados num campo, seletores…) são
 * ignorados na análise, então `await page.fill('#x', 'process')` continua
 * válido. Já o código dentro de `${...}` num template literal É analisado.
 */

export interface ScriptValidation {
  ok: boolean;
  reasons: string[];
}

export const MAX_SCRIPT_LENGTH = 200_000;

// Marcador que substitui o conteúdo de cada texto entre aspas.
const STR = "\u0000";

/**
 * Remove comentários e troca o conteúdo de strings por um marcador, mantendo
 * o código que roda de verdade (inclusive o de dentro de `${...}`).
 */
export function stripLiterals(src: string): string {
  let out = "";
  let i = 0;
  // pilha de contextos: "code" | "tpl" (dentro de template literal)
  // para "code" que veio de `${`, guardamos a profundidade de chaves.
  const stack: { kind: "code" | "tpl"; depth: number }[] = [{ kind: "code", depth: 0 }];

  while (i < src.length) {
    const top = stack[stack.length - 1];
    const ch = src[i];
    const next = src[i + 1];

    if (top.kind === "tpl") {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "`") {
        stack.pop();
        out += STR;
        i++;
        continue;
      }
      if (ch === "$" && next === "{") {
        stack.push({ kind: "code", depth: 0 });
        out += " ";
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    // contexto de código
    if (ch === "/" && next === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\") i++;
        i++;
      }
      i++;
      out += STR;
      continue;
    }
    if (ch === "`") {
      stack.push({ kind: "tpl", depth: 0 });
      i++;
      continue;
    }
    if (ch === "{") top.depth++;
    if (ch === "}") {
      if (top.depth === 0 && stack.length > 1) {
        // fim de um `${ ... }` — volta para dentro do template
        stack.pop();
        out += " ";
        i++;
        continue;
      }
      top.depth--;
    }
    out += ch;
    i++;
  }
  return out;
}

const FORBIDDEN_IDENTIFIERS: { re: RegExp; reason: string }[] = [
  { re: /\bprocess\b/, reason: "uso de `process` (acesso a variáveis de ambiente e ao sistema)" },
  { re: /\brequire\b/, reason: "uso de `require`" },
  { re: /\bimport\b/, reason: "uso de `import`" },
  { re: /\b(module|exports)\b/, reason: "uso de `module`/`exports`" },
  { re: /\b(global|globalThis)\b/, reason: "uso de `global`/`globalThis`" },
  { re: /\beval\b/, reason: "uso de `eval`" },
  { re: /\bFunction\b/, reason: "uso do construtor `Function`" },
  { re: /\bconstructor\b/, reason: "acesso a `constructor`" },
  { re: /\b__proto__\b|\bprototype\b/, reason: "acesso a `__proto__`/`prototype`" },
  { re: /\bthis\b/, reason: "uso de `this` (aponta para o objeto global neste contexto)" },
  { re: /\b(child_process|worker_threads|vm)\b/, reason: "módulo de sistema não permitido" },
];

export function validateAutomationScript(script: string): ScriptValidation {
  const reasons: string[] = [];

  if (typeof script !== "string" || script.trim() === "") {
    return { ok: false, reasons: ["o script está vazio"] };
  }
  if (script.length > MAX_SCRIPT_LENGTH) {
    reasons.push(`o script é grande demais (limite de ${MAX_SCRIPT_LENGTH} caracteres)`);
  }

  const code = stripLiterals(script);

  for (const { re, reason } of FORBIDDEN_IDENTIFIERS) {
    if (re.test(code)) reasons.push(reason);
  }

  // Acesso a propriedade por texto (`obj["x"]` / obj[`x`]) é o jeito clássico
  // de driblar a checagem de identificadores acima.
  if (new RegExp(`\\[\\s*${STR}`).test(code)) {
    reasons.push("acesso a propriedade por texto (ex.: obj['nome'])");
  }

  return { ok: reasons.length === 0, reasons };
}

export function formatValidationError(v: ScriptValidation): string {
  return `Script bloqueado por segurança: ${v.reasons.join("; ")}.`;
}
