import { useEffect, useState } from "react";
import { api } from "../api/client";

/**
 * Consulta uma vez se o backend tem IA configurada (ANTHROPIC_API_KEY).
 * Usado pra mostrar um aviso nas telas dos agentes quando o sistema está
 * rodando em modo heurístico (sem IA).
 */
export function useAIStatus() {
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    api
      .get("/health")
      .then((res) => setAiEnabled(!!res.data.aiEnabled))
      .catch(() => setAiEnabled(null));
  }, []);

  return aiEnabled;
}
