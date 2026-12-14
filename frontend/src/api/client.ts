import axios from "axios";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:3333",
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Sem isso, qualquer ação (criar projeto, salvar caso de teste, o que
// for) falhava EM SILÊNCIO quando a sessão expirava — sem mensagem
// nenhuma, parecendo que o sistema travou. Aqui a gente detecta 401 em
// QUALQUER chamada, limpa o token velho e manda pra tela de login —
// cada tela continua livre pra mostrar sua própria mensagem de erro
// pros outros tipos de falha (rede, validação, etc.), isso aqui só
// cobre "sua sessão não é mais válida".
api.interceptors.response.use(
  (response) => {
    // Aberto pelo QA Manager dentro de um projeto: nesta aba, a lista de projetos mostra só o projeto dele
    // (o aviso no topo tem "Ver todos os projetos"). Se o projeto travado não existe mais, não esconde nada.
    try {
      const lock = sessionStorage.getItem("qmLock");
      const cfg = response.config;
      if (lock && String(cfg.method).toLowerCase() === "get" && /\/projects\/?$/.test(String(cfg.url || "").split("?")[0]) && Array.isArray(response.data)) {
        const only = response.data.filter((p: any) => p?.id === lock);
        if (only.length) response.data = only;
      }
    } catch { /* sem sessionStorage: mostra tudo */ }
    return response;
  },
  (error) => {
    if (error?.response?.status === 401 && window.location.pathname !== "/login") {
      localStorage.removeItem("token");
      window.location.href = "/login";
    }
    return Promise.reject(error);
  }
);


/**
 * Mensagem de erro útil para mostrar na tela. Distingue:
 *  - o servidor respondeu com erro (usa a mensagem dele);
 *  - o servidor NÃO respondeu (backend parado, URL errada, rede) — a causa
 *    mais comum de "não consigo criar/salvar nada".
 */
export function apiErrorMessage(err: any, fallback = "Erro inesperado."): string {
  const data = err?.response?.data;
  if (data?.error) return String(data.error);
  if (err?.response) return `${fallback} (o servidor respondeu ${err.response.status})`;
  if (err?.request || err?.code === "ERR_NETWORK") {
    const base = (api.defaults.baseURL as string) || "o servidor";
    return `Não consegui falar com o backend em ${base}. Ele está rodando? (no Docker: docker compose logs backend)`;
  }
  return err?.message || fallback;
}

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3333";
const WS_URL = import.meta.env.VITE_WS_URL || API_URL.replace(/^http/, "ws");

// O canal "ao vivo" exige o token de login (o WebSocket não usa o cabeçalho
// Authorization) — sem ele o servidor recusa a conexão.
export function liveWsUrl(executionId: string): string {
  const token = localStorage.getItem("token") || "";
  return `${WS_URL}/ws/live?executionId=${encodeURIComponent(executionId)}&token=${encodeURIComponent(token)}`;
}

/** Baixa um arquivo gerado pelo backend (zip/xlsx) usando o login atual. */
export async function downloadFile(
  path: string,
  fallbackName: string,
  body?: unknown
): Promise<Record<string, string>> {
  const res = body === undefined
    ? await api.get(path, { responseType: "blob" })
    : await api.post(path, body, { responseType: "blob" });
  let name = fallbackName;
  const cd = String(res.headers["content-disposition"] || "");
  const m = cd.match(/filename="?([^";]+)"?/);
  if (m) name = m[1];
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return res.headers as unknown as Record<string, string>;
}

/** Erro de um download (a resposta vem como blob, então a mensagem precisa ser lida do blob). */
export async function downloadErrorMessage(err: any, fallback: string): Promise<string> {
  const blob = err?.response?.data;
  if (blob instanceof Blob) {
    try {
      const parsed = JSON.parse(await blob.text());
      if (parsed?.error) return String(parsed.error);
    } catch {
      /* cai no padrão */
    }
  }
  return apiErrorMessage(err, fallback);
}
