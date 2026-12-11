/**
 * Deixa os passos de um caso completos para LEITURA humana (caso no QA Manager e "passos para reproduzir" do bug).
 * Não muda o que o robô executa: só acrescenta contexto óbvio (login, tela, verificação) e preenche "esperado" que faltava.
 * Idempotente: caso que já está completo volta igual.
 */
export interface RawStep { action?: string; expected?: string }
export interface EnrichInput { title: string; module?: string | null; startPath?: string | null; steps: unknown; profile?: string | null }

const clean = (s: unknown) => String(s || "").replace(/\s+/g, " ").trim();
const stripTag = (t: string) => t.replace(/^\s*QA-AUTO\s*/i, "").trim();

/** Esperado razoável para um passo que veio sem esperado, a partir do verbo. */
export function expectedFor(action: string): string {
  const a = action.toLowerCase();
  if (/^(acessar|abrir|ir para|navegar)/.test(a)) return "A tela carrega sem erro de JavaScript nem de requisição";
  if (/^(preencher|digitar|informar)/.test(a)) return "O campo aceita o valor informado";
  if (/^(selecionar|escolher)/.test(a)) return "A opção fica selecionada";
  if (/^(marcar|desmarcar)/.test(a)) return "A caixa fica no estado esperado";
  if (/^(clicar|enviar|salvar|confirmar|cadastrar|verificar cadastro|pré-cadastrar|pre-cadastrar)/.test(a)) return "A ação responde sem erro e a tela reflete o resultado";
  if (/^(verificar|validar|conferir)/.test(a)) return "A verificação é atendida";
  return "";
}

/** Resultado final em linguagem de teste, a partir do título do caso. */
export function finalExpectation(title: string): string {
  const t = stripTag(title);
  return `Cenário atendido: ${t}. Sem erros na tela, no console nem nas chamadas à API.`;
}

export function enrichSteps(input: EnrichInput): { action: string; expected: string }[] {
  const raw = (Array.isArray(input.steps) ? (input.steps as RawStep[]) : []).filter((s) => s && clean(s.action));
  const out: { action: string; expected: string }[] = [];
  const path = clean(input.startPath);
  const mentionsLogin = raw.some((s) => /\b(login|entrar|autenticar|logar)\b/i.test(clean(s.action)));
  if (input.profile && !mentionsLogin) out.push({ action: `Entrar no sistema com o perfil ${input.profile}`, expected: "Login concluído e menu do perfil visível" });
  const firstIsAccess = /^(acessar|abrir|ir para|navegar)/i.test(clean(raw[0]?.action));
  if (path && !firstIsAccess && !raw.some((s) => clean(s.action).includes(path))) out.push({ action: `Acessar ${path}`, expected: "A tela carrega sem erro de JavaScript nem de requisição" });
  for (const s of raw) {
    const action = clean(s.action);
    out.push({ action, expected: clean(s.expected) || expectedFor(action) });
  }
  const actionLikeCount = raw.length;
  const lastExpected = out.length ? out[out.length - 1].expected : "";
  // caso curto (só abrir a tela): fecha com a verificação do que o título promete
  if (actionLikeCount <= 2 || !lastExpected) out.push({ action: `Verificar: ${stripTag(input.title)}`, expected: finalExpectation(input.title) });
  return out;
}

export function stepsAsText(steps: { action: string; expected: string }[]): string {
  return steps.map((s, i) => `${i + 1}. ${s.action}${s.expected ? ` → esperado: ${s.expected}` : ""}`).join("\n");
}
