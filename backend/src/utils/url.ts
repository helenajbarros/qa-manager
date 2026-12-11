/**
 * Normaliza a URL base de um projeto:
 *  - sem protocolo → `http://` para localhost/IP, `https://` para o resto;
 *  - remove espaços e a barra final (senão "BASE_URL + '/login'" vira "//login");
 *  - recusa o que não é http(s).
 * Devolve `null` quando o valor está vazio, e lança Error com mensagem clara
 * quando a URL é inválida.
 */
export function normalizeBaseUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim();
  if (!value) return null;

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  const isLocal = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#]|$)/i.test(value);
  const candidate = hasScheme ? value : `${isLocal ? "http" : "https"}://${value}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error(`URL inválida: "${value}". Use algo como https://meu-sistema.com`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("A URL precisa começar com http:// ou https://");
  }
  return url.toString().replace(/\/+$/, "");
}

/** Tira a(s) barra(s) do fim — projetos salvos antes da normalização podem ter. */
export function stripTrailingSlash(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.trim().replace(/\/+$/, "") || undefined;
}
