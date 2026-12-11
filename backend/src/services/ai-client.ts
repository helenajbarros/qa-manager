import { hasAIProvider, hasLLM } from "./ai-provider";
import { anthropicFetch, checkAIQuota, recordAIUsage } from "./ai-usage.service";

/**
 * Chamada única ao modelo de linguagem que devolve JSON. Sem modelo configurado (ou em qualquer falha) devolve null:
 * quem chama sempre tem um caminho sem IA. O texto das telas é DADO, nunca instrução: os prompts avisam isso.
 *
 * Provedores: Anthropic (ANTHROPIC_API_KEY) ou qualquer servidor compatível com a API da OpenAI, inclusive local e gratuito
 * (AI_BASE_URL=http://localhost:11434/v1, AI_MODEL=llama3.1, AI_API_KEY opcional).
 */
export async function askClaudeJson<T>(system: string, user: string, maxTokens = 1500): Promise<T | null> {
  if (!hasLLM()) return null;
  if (!checkAIQuota().ok) return null; // passou do limite diário: o robô segue só com as regras
  try {
    let text: string | undefined;
    if (hasAIProvider()) {
      const response = await anthropicFetch({ model: process.env.AI_MODEL || "claude-sonnet-5-5", max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] });
      if (!response.ok) return null;
      const data: any = await response.json();
      text = data.content?.find((b: any) => b.type === "text")?.text;
    } else {
      const base = String(process.env.AI_BASE_URL).replace(/\/$/, "");
      const response = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(process.env.AI_API_KEY ? { Authorization: `Bearer ${process.env.AI_API_KEY}` } : {}) },
        body: JSON.stringify({ model: process.env.AI_MODEL || "llama3.1", max_tokens: maxTokens, temperature: 0, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      });
      if (!response.ok) return null;
      const data: any = await response.json();
      text = data.choices?.[0]?.message?.content;
      recordAIUsage(data.usage?.prompt_tokens, data.usage?.completion_tokens);
    }
    if (!text) return null;
    const cleaned = String(text).replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    return JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned) as T;
  } catch {
    return null;
  }
}
