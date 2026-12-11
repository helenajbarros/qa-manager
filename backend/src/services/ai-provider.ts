/**
 * Ponto único que decide se o sistema tem um provedor de IA configurado.
 * Todo agente consulta isso antes de decidir entre a versão com IA
 * (Anthropic) e a versão heurística (sem IA, determinística).
 *
 * Pra "ligar" a IA no futuro: só configurar ANTHROPIC_API_KEY no
 * backend/.env. Nenhum código precisa mudar — os agentes já checam isso
 * em tempo de execução, não em build.
 */
import { isAIEnabled } from "./ai-switch";

export function hasAIProvider(): boolean {
  return !!process.env.ANTHROPIC_API_KEY && isAIEnabled();
}

/**
 * Qualquer modelo de linguagem disponível para as funções novas do robô (revisar telas, sugerir casos, entender o chat):
 * a chave da Anthropic OU um modelo local/gratuito compatível com a API da OpenAI (ex.: Ollama em http://localhost:11434/v1,
 * LM Studio, vLLM) configurado em AI_BASE_URL + AI_MODEL.
 */
export function hasLLM(): boolean {
  return hasAIProvider() || (!!process.env.AI_BASE_URL && isAIEnabled());
}
