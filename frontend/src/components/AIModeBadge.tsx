import { useAIStatus } from "../hooks/useAIStatus";

/**
 * Mostra se a tela atual está operando com IA (Anthropic) ou em modo
 * heurístico (sem custo de API, resultados mais simples). Aparece nas
 * telas dos agentes (Casos de Teste, Documentação).
 */
export default function AIModeBadge() {
  const aiEnabled = useAIStatus();

  if (aiEnabled === null) return null;

  if (aiEnabled) {
    return (
      <span className="inline-flex items-center gap-1 text-xs bg-indigo-500/15 text-indigo-300 px-2.5 py-1 rounded-full">
        ✨ Modo IA ativado
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 text-xs bg-slate-800 text-slate-400 px-2.5 py-1 rounded-full"
      title="Configure ANTHROPIC_API_KEY no backend/.env pra ativar a versão com IA"
    >
      ⚙️ Modo heurístico (sem IA)
    </span>
  );
}
