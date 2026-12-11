/**
 * Quem pode o quê (equipe de qualidade):
 *  - ADMIN: tudo, inclusive usuários, chave da IA, limites e uso;
 *  - QA_MANAGER: tudo da operação, inclusive gravar no sistema testado (Enviar ao sistema, CRUD, agendar);
 *  - QA: roda em "Só conferir", cancela, vê relatórios, cria casos e bugs, ensina o robô, aprova achados da IA, envia ao QA Manager;
 *    NÃO grava no sistema testado, não agenda, não mexe em ambiente nem apaga projeto;
 *  - DEVELOPER: vê tudo e atualiza bugs;
 *  - PRODUCT_OWNER, CLIENT, READER: só leitura.
 */
export type RoleName = "ADMIN" | "QA_MANAGER" | "QA" | "DEVELOPER" | "PRODUCT_OWNER" | "CLIENT" | "READER";

export const ROLE_LABEL: Record<RoleName, string> = {
  ADMIN: "Administrador",
  QA_MANAGER: "Líder de QA",
  QA: "Analista de QA",
  DEVELOPER: "Desenvolvedor",
  PRODUCT_OWNER: "Product Owner",
  CLIENT: "Cliente",
  READER: "Leitor",
};

export const ROLE_SUMMARY: Record<RoleName, string> = {
  ADMIN: "Tudo, incluindo usuários, chave da IA, limites e uso.",
  QA_MANAGER: "Tudo da operação, inclusive gravar no sistema testado (Enviar ao sistema, CRUD, agendamentos, ambiente).",
  QA: "Roda em “Só conferir”, cancela, vê relatórios, cria casos e bugs, ensina o robô, aprova achados da IA e envia ao QA Manager. Não grava no sistema testado nem agenda.",
  DEVELOPER: "Vê tudo e atualiza bugs.",
  PRODUCT_OWNER: "Somente leitura.",
  CLIENT: "Somente leitura.",
  READER: "Somente leitura.",
};

export const isRoleName = (r: unknown): r is RoleName => typeof r === "string" && r in ROLE_LABEL;

const READ_ONLY: RoleName[] = ["PRODUCT_OWNER", "CLIENT", "READER", "DEVELOPER"];

/** Ações que gravam no sistema testado ou mudam a operação: só ADMIN e QA_MANAGER. */
function needsManager(method: string, p: string, body: any): boolean {
  if (method === "DELETE" && /^\/projects\/[^/]+$/.test(p)) return true;
  if (p.startsWith("/integrations/clickup/") && method !== "GET" && p !== "/integrations/clickup/send") return true; // token e lista: só Líder de QA/Admin
  if (!p.startsWith("/autopilot")) return false;
  if (method === "POST" && p === "/autopilot") return !(body?.noWrites === true) || body?.editOwn === true || body?.deleteOwn === true;
  if (method === "POST" && /^\/autopilot\/(?!qa-manager|pthi|cancel|export|chat|docs|memory|scope|client-project|quick)[^/]+\/send$/.test(p)) return true;
  if (method === "POST" && p.startsWith("/autopilot/pthi/")) return true;
  if (method === "PUT" && (p === "/autopilot/schedule" || p === "/autopilot/environment")) return true;
  if (method === "DELETE" && p === "/autopilot/client-project") return true;
  return false;
}

/** null = liberado; senão, a mensagem do bloqueio. */
export function denyReason(role: string | undefined, method: string, path: string, body?: any): string | null {
  const r = isRoleName(role) ? role : "READER";
  const m = method.toUpperCase();
  const p = path.replace(/\/+$/, "") || "/";
  if (p.startsWith("/auth") || p === "/health") return null;
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return null;
  if (r === "ADMIN") return null;
  if (READ_ONLY.includes(r)) {
    if (r === "DEVELOPER" && p.startsWith("/bugs")) return null;
    return "Seu perfil só pode consultar. Peça a um administrador para mudar o seu perfil.";
  }
  if (r === "QA" && needsManager(m, p, body)) return "Esta ação grava no sistema testado ou muda a operação: precisa do perfil Líder de QA ou Administrador. Use “Só conferir”.";
  return null;
}
