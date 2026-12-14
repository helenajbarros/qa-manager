/** Hosts do sistema e da API: iguais, ou um é subdomínio/irmão do outro (api.x.com × app.x.com), são "do mesmo sistema". */
export function specHostMismatch(appUrl: string, apiUrl: string | null | undefined): { app: string; api: string } | null {
  try {
    if (!apiUrl) return null;
    const a = new URL(appUrl).hostname.toLowerCase().replace(/^www\./, "");
    const b = new URL(apiUrl).hostname.toLowerCase().replace(/^www\./, "");
    if (a === b) return null;
    const root = (h: string) => h.split(".").slice(-2).join(".");
    if (root(a) === root(b) && a.split(".").length > 2 && root(a) !== a) return null;
    return { app: a, api: b };
  } catch {
    return null;
  }
}

/** Endereço que parece de teste/homologação/local. Qualquer outro é tratado como produção. */
export function looksLikeTestEnv(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "host.docker.internal" || host.endsWith(".localhost") || host.endsWith(".test")) return true;
    return host.split(/[.-]/).some((p) => ["staging", "stage", "stg", "dev", "test", "sandbox", "homolog", "hml", "homologacao", "uat"].includes(p));
  } catch {
    return false;
  }
}
