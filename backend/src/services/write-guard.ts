/**
 * Modo conferência: o robô preenche, avança e clica à vontade, mas qualquer GRAVAÇÃO no sistema
 * (POST/PUT/PATCH/DELETE) é bloqueada e respondida com sucesso simulado. Login e consultas passam.
 */
import type { BrowserContext } from "playwright";

/** POST que só CONSULTA (listas, buscas, filtros, permissões): precisa passar, senão a tela quebra */
export const isReadLikeUrl = (u: string) => /\/(list|lists|search|query|filter|filters|find|fetch|get|count|counts|acl|me|check|validate|exists|lookup|autocomplete|report|reports|export|graphql|stats|statistics|dashboard|options|select)(\b|\/|\?|$)/i.test(u.split("?")[0]);

/** login/sessão/logout continuam passando na conferência */
export const isAuthUrl = (u: string) => /\/(auth|login|signin|sign-in|token|session|sessions|refresh|logout|oauth)\b/i.test(u);

export async function installWriteGuard(context: BrowserContext, log?: (msg: string) => void): Promise<void> {
  await context.route("**/*", async (route) => {
    const req = route.request();
    const m = req.method().toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(m) || isAuthUrl(req.url()) || (m === "POST" && isReadLikeUrl(req.url()))) return route.continue();
    log?.(`[conferência] ${m} ${req.url()} bloqueado (nada é gravado nesta rodada)`);
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}
