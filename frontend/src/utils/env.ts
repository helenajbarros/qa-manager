/** Endereço que parece de teste/homologação/local. Qualquer outro é tratado como produção (pode ter dados de outros projetos). */
export function looksLikeTestEnv(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost") || host.endsWith(".test")) return true;
    return host.split(/[.-]/).some((p) => ["staging", "stage", "stg", "dev", "test", "sandbox", "homolog", "hml", "homologacao", "uat"].includes(p));
  } catch {
    return false;
  }
}
