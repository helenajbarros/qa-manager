import { anthropicFetch } from "./ai-usage.service";
/**
 * Agente Investigador — quando um teste falha, recebe tudo que foi
 * capturado durante a execução (erro de asserção, logs de console/JS,
 * requisições de rede com erro) e usa IA (quando disponível) para apontar
 * a causa provável, a área do sistema mais provavelmente envolvida e uma
 * sugestão de correção acionável — em vez de só registrar o erro cru no
 * bug. Sem ANTHROPIC_API_KEY, cai na versão heurística (regras simples
 * sobre status HTTP e padrões de erro de JS) em vez de não analisar nada.
 */

import { hasAIProvider } from "./ai-provider";
import { investigateFailureHeuristic } from "./fallback-agents.service";

const SYSTEM_PROMPT = `Você é o Agente Investigador de QA. Um teste automatizado falhou.
Você recebe: o erro de asserção (se houver), os logs de console/JS do navegador durante a
execução, e as requisições HTTP que retornaram erro. Com base SOMENTE nessas evidências, produza:

1. "probableCause": a causa mais provável da falha, em 1-3 frases objetivas e técnicas.
2. "affectedArea": em que camada/área do sistema o problema provavelmente está
   (ex: "validação do formulário de login no frontend", "endpoint POST /api/login retornando 500",
   "erro de CSS/layout na página de checkout", "timeout de rede"). Não invente caminhos de
   arquivo específicos que você não pode saber a partir das evidências — fale em termos de
   área/funcionalidade, não de nome de arquivo.
3. "suggestedFix": uma sugestão de correção específica e acionável, em poucas frases.

Se as evidências forem insuficientes para uma conclusão confiante, diga isso explicitamente
em vez de inventar uma causa.

Responda APENAS com JSON válido (sem markdown, sem texto antes ou depois):
{ "probableCause": "string", "affectedArea": "string", "suggestedFix": "string" }`;

export interface InvestigationInput {
  testCaseTitle: string;
  errorMessage?: string;
  consoleLogs: string[];
  networkErrors: { url: string; status: number }[];
  visualDiffPercent?: number;
}

export interface InvestigationResult {
  probableCause: string;
  affectedArea: string;
  suggestedFix: string;
}

export async function investigateFailure(
  input: InvestigationInput
): Promise<InvestigationResult | null> {
  if (!hasAIProvider()) {
    return investigateFailureHeuristic(input);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY as string;

  const hasSignal =
    input.errorMessage || input.consoleLogs.length || input.networkErrors.length || input.visualDiffPercent;
  if (!hasSignal) return null;

  const userContent = `Caso de teste: ${input.testCaseTitle}

Erro de asserção: ${input.errorMessage || "(nenhum — pode ser uma regressão visual)"}

${input.visualDiffPercent ? `Diferença visual detectada pelo Agente Visual: ${input.visualDiffPercent}%\n` : ""}
Logs de console/JS durante a execução:
${input.consoleLogs.slice(0, 25).join("\n") || "(nenhum)"}

Requisições HTTP com erro durante a execução:
${input.networkErrors.slice(0, 25).map((e) => `${e.status} ${e.url}`).join("\n") || "(nenhuma)"}`;

  try {
    const response = await anthropicFetch({
        model: process.env.AI_MODEL || "claude-sonnet-5-5",
        max_tokens: 800,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      });

    if (!response.ok) return null;

    const data = await response.json();
    const textBlock = data.content.find((b: any) => b.type === "text");
    if (!textBlock) return null;

    const cleaned = textBlock.text.replace(/```json|```/g, "").trim();
    return JSON.parse(cleaned) as InvestigationResult;
  } catch {
    // se a chamada de IA falhar por qualquer motivo (rede, rate limit etc.),
    // não deixamos o bug sem nenhuma análise — caímos no heurístico
    return investigateFailureHeuristic(input);
  }
}
