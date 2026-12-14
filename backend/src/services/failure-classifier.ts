/**
 * Classifica a causa provável de uma falha para o robô não acusar o sistema por algo que não é bug dele:
 *  - ambiente: servidor fora do ar, DNS, conexão, 502/503/504 → não abre bug, só avisa;
 *  - teste: seletor não encontrado / texto esperado mudou → provável teste desatualizado (bug de baixa prioridade);
 *  - sistema: erro 5xx/4xx de API, erro de JavaScript, resposta errada → bug de verdade.
 */
export type FailureCategory = "ambiente" | "teste" | "sistema";

export interface Classification {
  category: FailureCategory;
  reason: string;
}

const ENV = [
  /Login autom[aá]tico falhou/i, // sem sessão o teste nem começou: é acesso/ambiente, não bug da tela testada
  /net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_TIMED_OUT|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|SSL|CERT)/i,
  /ECONNREFUSED|ENOTFOUND|EAI_AGAIN/i,
  /HTTP (502|503|504)\b/,
  /Tempo limite do navegador|browser has been closed|Target closed|Target page, context or browser has been closed/i,
];
const TEST = [
  /waiting for (locator|selector)|locator\.\w+: Timeout|strict mode violation|element is not (attached|visible|stable)|no element matches|Unable to find|not found in the DOM/i,
  /Timeout \d+ms exceeded.*(click|fill|selectOption|check)/i,
  /Unexpected identifier|Unexpected token|SyntaxError|is not defined.*Preencha/i,
];
const SYSTEM = [
  /HTTP [45]\d\d em /,
  /Erro JS:|pageerror|Uncaught|TypeError|ReferenceError/i,
  /Expected|Received|toBe|toMatch|toContain/,
];

export function classifyFailure(errorMessage: string | null | undefined, networkErrors: { url?: string; status: number }[] = []): Classification {
  const msg = String(errorMessage || "");
  for (const re of ENV) if (re.test(msg)) return { category: "ambiente", reason: /Login autom[aá]tico falhou/i.test(msg) ? "o login automático não funcionou (senha do perfil, limite de tentativas ou tela de login diferente) — o teste nem começou" : "o ambiente parece indisponível (conexão, DNS, certificado ou servidor 502/503/504)" };
  // Só 5xx de infraestrutura nos pedidos de rede e nenhuma outra pista → ambiente
  const infra = networkErrors.filter((n) => [502, 503, 504].includes(n.status));
  if (infra.length && infra.length === networkErrors.length && !msg.trim()) return { category: "ambiente", reason: "gateway/servidor indisponível (502/503/504)" };
  // erro real do sistema vence "teste quebrado": a tela pode ter falhado, por isso o seletor não apareceu
  for (const re of SYSTEM.slice(0, 2)) if (re.test(msg)) return { category: "sistema", reason: "o sistema devolveu erro (API ou JavaScript) durante o teste" };
  if (networkErrors.some((n) => n.status >= 500 && ![502, 503, 504].includes(n.status))) return { category: "sistema", reason: "uma chamada devolveu erro 5xx" };
  for (const re of TEST) if (re.test(msg)) return { category: "teste", reason: "elemento esperado não foi encontrado — a tela pode ter mudado e o teste precisar de atualização" };
  if (SYSTEM.some((re) => re.test(msg))) return { category: "sistema", reason: "a verificação do teste não bateu com o que o sistema mostrou" };
  return { category: "sistema", reason: "falha sem causa externa identificada" };
}
