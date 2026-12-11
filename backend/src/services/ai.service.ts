import { anthropicFetch } from "./ai-usage.service";
/**
 * Agente QA — gera casos de teste automaticamente a partir de uma
 * descrição de requisito, usando a API da Anthropic quando disponível.
 *
 * Isso é a base real do "Agente QA" descrito no briefing. Os outros
 * agentes (Executor, Visual, Exploratório, Investigador, Documentação)
 * seguem o mesmo padrão: um prompt especializado + parsing estruturado
 * da resposta. Ver docs/ROADMAP.md para como estendê-los.
 *
 * Sem ANTHROPIC_API_KEY configurada, cada função aqui cai automaticamente
 * na versão heurística (fallback-agents.service.ts) — o sistema continua
 * 100% funcional, só com resultados mais simples/genéricos. Assim que a
 * chave for configurada, a versão com IA volta a ser usada sem precisar
 * mudar nenhum código.
 */

import { hasAIProvider } from "./ai-provider";
import { generateTestCasesHeuristic, generateAutomationScriptHeuristic } from "./fallback-agents.service";

interface GeneratedTestCase {
  title: string;
  type: string;
  priority: string;
  preconditions: string;
  steps: { action: string; expected: string }[];
  gherkin: string;
  tags: string[];
}

const SYSTEM_PROMPT = `Você é um Engenheiro de QA Sênior especializado em gerar casos de teste completos.
Dada a descrição de um requisito ou funcionalidade, gere um conjunto de casos de teste cobrindo:
- Fluxo principal (happy path)
- Cenários negativos
- Casos extremos (edge cases)
- Ao menos 1 caso do tipo smoke

Responda APENAS com um JSON válido (sem markdown, sem texto antes ou depois), no formato:
{
  "testCases": [
    {
      "title": "string",
      "type": "FUNCTIONAL | API | PERFORMANCE | SECURITY | ACCESSIBILITY | SMOKE | REGRESSION",
      "priority": "LOW | MEDIUM | HIGH | CRITICAL",
      "preconditions": "string",
      "steps": [{ "action": "string", "expected": "string" }],
      "gherkin": "Feature: ...\\nScenario: ...\\nGiven ...\\nWhen ...\\nThen ...",
      "tags": ["string"]
    }
  ]
}`;

export async function generateTestCasesFromRequirement(
  requirementText: string
): Promise<GeneratedTestCase[]> {
  if (!hasAIProvider()) {
    return generateTestCasesHeuristic(requirementText);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY as string;

  const response = await anthropicFetch({
      model: process.env.AI_MODEL || "claude-sonnet-5-5",
      max_tokens: 4000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: requirementText }],
    });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erro na API Anthropic: ${response.status} - ${errText}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b: any) => b.type === "text");
  if (!textBlock) throw new Error("Resposta da IA sem conteúdo de texto");

  const cleaned = textBlock.text.replace(/```json|```/g, "").trim();
  const parsed = JSON.parse(cleaned);
  return parsed.testCases as GeneratedTestCase[];
}

/**
 * Agente Executor (parte de geração) — transforma os passos de um caso
 * de teste em um script Playwright executável. O script gerado roda
 * dentro de executor.service.ts, que já injeta `page`, `expect` e
 * `BASE_URL` no escopo (ver contrato documentado lá).
 */
const AUTOMATION_SYSTEM_PROMPT = `Você é um Engenheiro de Automação de Testes especializado em Playwright (JavaScript).
Dado um caso de teste (título, passos e opcionalmente Gherkin) e a URL base do sistema, gere o CORPO
de uma função async que automatiza esse caso de teste.

Regras obrigatórias:
- NÃO escreva a declaração da função, apenas o corpo (statements soltos).
- NÃO use import/require, NÃO abra nem feche o browser — isso já é feito por fora.
- Você já tem disponíveis no escopo: "page" (Playwright Page), "expect(valor)" (retorna
  { toContain(x), toBe(x) }, que lança erro se a asserção falhar), "BASE_URL" (string), e
  "stepShot(rótulo)" (async — tira um print imediato rotulado, pra aparecer na "filmstrip"
  de resultado). Chame stepShot(...) depois de cada ação relevante (navegação, clique,
  preenchimento), com um rótulo curto descrevendo o que acabou de acontecer.
- Sempre comece navegando: await page.goto(BASE_URL); seguido de um stepShot inicial.
- Use seletores robustos (texto visível, role, ou atributos comuns como #id, [name=...]).
- Termine com pelo menos uma asserção usando expect(...).
- Se algum seletor exato não puder ser deduzido com certeza do caso de teste, use a melhor
  aproximação razoável baseada em texto visível (ex: page.click('text=Entrar')).

Responda APENAS com um JSON válido (sem markdown, sem texto antes ou depois):
{ "script": "await page.goto(BASE_URL);\\n..." }`;

export async function generateAutomationScript(
  testCase: { title: string; steps: unknown; gherkin?: string | null; startPath?: string | null },
  baseUrl?: string
): Promise<string> {
  if (!hasAIProvider()) {
    return generateAutomationScriptHeuristic(testCase, baseUrl);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY as string;

  const userContent = `URL base do projeto: ${baseUrl || "(não definida — assuma que BASE_URL já é a página inicial correta)"}
${testCase.startPath ? `Caminho direto desta tela: ${testCase.startPath} (comece o script navegando pra BASE_URL + esse caminho, não pra BASE_URL sozinha)` : ""}
Título do caso de teste: ${testCase.title}
Passos: ${JSON.stringify(testCase.steps)}
Gherkin: ${testCase.gherkin || "(não informado)"}
Observação: se o projeto tiver login automático configurado, ele já roda ANTES deste script —
não inclua passos de login aqui, comece direto no que este caso de teste especificamente testa.`;

  const response = await anthropicFetch({
      model: process.env.AI_MODEL || "claude-sonnet-5-5",
      max_tokens: 2000,
      system: AUTOMATION_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userContent }],
    });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erro na API Anthropic: ${response.status} - ${errText}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b: any) => b.type === "text");
  if (!textBlock) throw new Error("Resposta da IA sem conteúdo de texto");

  const cleaned = textBlock.text.replace(/```json|```/g, "").trim();
  const parsed = JSON.parse(cleaned);
  return parsed.script as string;
}

/**
 * Agente de Documentação — gera documentos em Markdown (Plano de Teste,
 * Release Notes, Documentação Técnica, Manual do Usuário, Documentação
 * de API, Wiki) a partir do estado real do projeto (casos de teste,
 * bugs, requisitos, exploração). O contexto é montado em
 * (contexto de documentação removido).
 */
export type DocumentType =
  | "TEST_PLAN"
  | "RELEASE_NOTES"
  | "TECHNICAL"
  | "USER_MANUAL"
  | "API_DOC"
  | "WIKI";

export const DOCUMENT_TITLES: Record<DocumentType, string> = {
  TEST_PLAN: "Plano de Teste",
  RELEASE_NOTES: "Release Notes",
  TECHNICAL: "Documentação Técnica",
  USER_MANUAL: "Manual do Usuário",
  API_DOC: "Documentação da API",
  WIKI: "Wiki do Projeto",
};

const DOCUMENT_SYSTEM_PROMPTS: Record<DocumentType, string> = {
  TEST_PLAN: `Você é o Agente de Documentação de QA. Gere um PLANO DE TESTE completo e profissional
em Markdown a partir do contexto fornecido (projeto, requisitos e casos de teste existentes).
Inclua: objetivo, escopo (dentro/fora), estratégia de teste, tipos de teste cobertos, critérios
de entrada/saída, ambiente necessário, riscos e um cronograma sugerido genérico (sem datas reais,
use "Semana 1", "Semana 2" etc). Baseie o escopo nos casos de teste reais fornecidos no contexto —
não invente funcionalidades que não aparecem lá.`,
  RELEASE_NOTES: `Você é o Agente de Documentação de QA. Gere RELEASE NOTES em Markdown com base
nos bugs corrigidos e execuções de teste fornecidos no contexto. Separe em seções: Correções de
Bugs, Testes Realizados Nesta Versão, Riscos Conhecidos (bugs ainda abertos, se houver). Tom
profissional e direto.`,
  TECHNICAL: `Você é o Agente de Documentação de QA. Gere uma DOCUMENTAÇÃO TÉCNICA em Markdown
descrevendo o estado da suíte de testes do projeto: distribuição de casos de teste por tipo e
prioridade, percentual de automação, bugs conhecidos agrupados por severidade, e recomendações
técnicas objetivas de melhoria da cobertura, com base SOMENTE no contexto fornecido.`,
  USER_MANUAL: `Você é o Agente de Documentação de QA. Gere um MANUAL DO USUÁRIO em Markdown para
o sistema descrito no contexto (páginas, formulários e fluxos encontrados pela exploração
automática, ou casos de teste funcionais se não houver exploração). Estruture por
funcionalidade/página, com passo a passo em linguagem simples, para um usuário final não técnico.
Se o contexto for insuficiente para alguma seção, diga isso explicitamente em vez de inventar.`,
  API_DOC: `Você é o Agente de Documentação de QA. Gere uma DOCUMENTAÇÃO DE API em Markdown com
base nos casos de teste do tipo API fornecidos no contexto, inferindo endpoints, métodos HTTP e
comportamento esperado a partir dos passos e do Gherkin de cada caso. Se não houver casos de teste
de API suficientes, diga isso explicitamente em vez de inventar endpoints.`,
  WIKI: `Você é o Agente de Documentação de QA. Gere uma página de WIKI em Markdown resumindo o
projeto: visão geral, status atual de qualidade (baseado nos bugs e na cobertura de testes do
contexto), e uma lista de seções sugeridas para o time expandir depois (arquitetura, onboarding,
processo de deploy etc — apenas como sugestão de estrutura, sem inventar conteúdo que não existe).`,
};

export async function generateDocument(type: DocumentType, context: string): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY não configurada no backend/.env — necessária para o Agente de Documentação."
    );
  }

  const response = await anthropicFetch({
      model: process.env.AI_MODEL || "claude-sonnet-5-5",
      max_tokens: 4000,
      system: DOCUMENT_SYSTEM_PROMPTS[type],
      messages: [{ role: "user", content: context }],
    });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erro na API Anthropic: ${response.status} - ${errText}`);
  }

  const data = await response.json();
  const textBlock = data.content.find((b: any) => b.type === "text");
  if (!textBlock) throw new Error("Resposta da IA sem conteúdo de texto");

  // Aqui o retorno é Markdown puro (não JSON) — cada agente decide o
  // formato mais adequado ao que produz.
  return textBlock.text as string;
}