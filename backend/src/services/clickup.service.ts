import { prisma } from "../config/db";
import { encryptSecret, revealSecret } from "../utils/secret";

/**
 * ClickUp: bug do Autopilot → task. SÓ MANUAL: nada vai sozinho; você marca os bugs e confirma.
 * O token fica criptografado (Integration provider "clickup"); nunca volta para a tela. Um bug já enviado leva a URL da task em externalIssueUrl.
 */
const API = "https://api.clickup.com/api/v2";
const PROVIDER = "clickup";

export interface ClickupConfig { tokenEnc?: string; listId?: string; listName?: string; listPath?: string }

async function row(projectId: string) {
  return prisma.integration.findFirst({ where: { projectId, provider: PROVIDER } });
}
export async function loadClickup(projectId: string): Promise<ClickupConfig> {
  return (((await row(projectId))?.config as any) || {}) as ClickupConfig;
}

/** Salva token (só se vier) e/ou lista escolhida. */
export async function saveClickup(projectId: string, patch: { token?: string; listId?: string; listName?: string; listPath?: string }): Promise<void> {
  const cur = await loadClickup(projectId);
  const next: ClickupConfig = { ...cur };
  if (typeof patch.token === "string" && patch.token.trim()) {
    const t = patch.token.trim();
    if (!/^pk_[A-Za-z0-9_]{10,}$/.test(t)) throw new Error("Isso não parece um token pessoal do ClickUp (começa com pk_). Pegue em ClickUp → Configurações → Apps → API Token.");
    next.tokenEnc = encryptSecret(t);
  }
  if (typeof patch.listId === "string") {
    next.listId = patch.listId.replace(/\D/g, "").slice(0, 20) || undefined;
    next.listName = patch.listName ? String(patch.listName).slice(0, 120) : undefined;
    next.listPath = patch.listPath ? String(patch.listPath).slice(0, 240) : undefined;
  }
  const r = await row(projectId);
  if (r) await prisma.integration.update({ where: { id: r.id }, data: { config: next as any } });
  else await prisma.integration.create({ data: { projectId, provider: PROVIDER, config: next as any } });
}
export async function removeClickup(projectId: string) {
  await prisma.integration.deleteMany({ where: { projectId, provider: PROVIDER } });
}
export async function clickupStatus(projectId: string) {
  const c = await loadClickup(projectId);
  return { hasToken: !!c.tokenEnc, listId: c.listId || null, listName: c.listName || null, listPath: c.listPath || null };
}

async function call(token: string, method: string, path: string, body?: unknown): Promise<any> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, { method, headers: { Authorization: token, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    } catch (e: any) {
      if (attempt < 3) { await new Promise((r) => setTimeout(r, 1500 * attempt)); continue; }
      throw new Error(`Não consegui falar com o ClickUp (${e?.cause?.code || e?.message || "sem resposta"}).`);
    }
    if (res.status === 429 && attempt < 3) { await new Promise((r) => setTimeout(r, 4000 * attempt)); continue; } // limite de 100 chamadas/min
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) throw new Error("O ClickUp recusou o token (401). Gere outro em ClickUp → Configurações → Apps → API Token.");
      throw new Error(`ClickUp ${res.status}: ${json?.err || json?.error || "erro"}`);
    }
    return json;
  }
  throw new Error("ClickUp não respondeu.");
}

async function tokenOf(projectId: string): Promise<string> {
  const c = await loadClickup(projectId);
  const t = revealSecret(c.tokenEnc);
  if (!t) throw new Error("Configure o token do ClickUp primeiro (Integrações → ClickUp).");
  return t;
}

export interface ListOption { id: string; name: string; path: string }

/** Listas (os "boards" onde a task cai) de todos os workspaces do token: Workspace / Espaço / Pasta / Lista. */
export async function listClickupLists(projectId: string): Promise<ListOption[]> {
  const token = await tokenOf(projectId);
  const out: ListOption[] = [];
  const teams = (await call(token, "GET", "/team")).teams || [];
  for (const t of teams) {
    const spaces = (await call(token, "GET", `/team/${t.id}/space?archived=false`)).spaces || [];
    for (const s of spaces) {
      for (const l of (await call(token, "GET", `/space/${s.id}/list?archived=false`)).lists || []) out.push({ id: String(l.id), name: l.name, path: `${t.name} / ${s.name} / ${l.name}` });
      for (const f of (await call(token, "GET", `/space/${s.id}/folder?archived=false`)).folders || []) {
        for (const l of f.lists || []) out.push({ id: String(l.id), name: l.name, path: `${t.name} / ${s.name} / ${f.name} / ${l.name}` });
      }
      if (out.length > 300) return out;
    }
  }
  return out;
}

const PRIORITY: Record<string, number> = { CRITICAL: 1, HIGH: 2, MEDIUM: 3, LOW: 4 }; // 1 urgente … 4 baixa

/** Monta a task a partir do bug (puro, para teste). */
export function buildTask(bug: any, tag: string): { name: string; markdown_description: string; priority: number; tags: string[] } {
  const layer = (String(bug.title).match(/\[(API|BACK-END|FRONT-END|MOBILE|SEGURANÇA|ACESSIBILIDADE|PERFORMANCE)\]/) || [])[1];
  const tags = [...new Set([tag.toLowerCase(), "bug", layer ? layer.toLowerCase() : "", bug.severity ? String(bug.severity).toLowerCase() : ""].filter(Boolean))];
  const sec = (h: string, v?: string | null) => (v && String(v).trim() ? `## ${h}\n${String(v).trim()}\n\n` : "");
  const md =
    `**Severidade:** ${bug.severity || "-"} · **Prioridade:** ${bug.priority || "-"}\n\n` +
    sec("Descrição", bug.description) +
    sec("Passos para reproduzir", bug.stepsToReproduce) +
    sec("Resultado esperado", bug.expectedResult) +
    sec("Resultado atual", bug.actualResult) +
    sec("Causa provável", bug.probableCause) +
    sec("Correção sugerida", bug.suggestedFix) +
    (Array.isArray(bug.evidenceUrls) && bug.evidenceUrls.length ? `## Evidências\n${bug.evidenceUrls.map((u: string) => `- ${u}`).join("\n")}\n\n` : "") +
    `_Aberto pelo QA Autopilot._`;
  return { name: String(bug.title).slice(0, 250), markdown_description: md.slice(0, 15000), priority: PRIORITY[String(bug.priority)] || 3, tags };
}

export interface SendResult { sent: { bugId: string; title: string; url: string }[]; skipped: { bugId: string; title: string; reason: string }[]; failed: { bugId: string; title: string; error: string }[] }

/** Envia os bugs escolhidos como tasks na lista escolhida. Quem já foi (externalIssueUrl do ClickUp) é pulado. */
export async function sendBugsToClickup(projectId: string, bugIds: string[], tag: string): Promise<SendResult> {
  const token = await tokenOf(projectId);
  const cfg = await loadClickup(projectId);
  if (!cfg.listId) throw new Error("Escolha em qual lista (board) do ClickUp as tasks devem cair.");
  const bugs = await prisma.bug.findMany({ where: { projectId, id: { in: bugIds.slice(0, 200) } } });
  const res: SendResult = { sent: [], skipped: [], failed: [] };
  for (const b of bugs as any[]) {
    if (/clickup\.com/i.test(String(b.externalIssueUrl || ""))) { res.skipped.push({ bugId: b.id, title: b.title, reason: "já foi enviado ao ClickUp" }); continue; }
    try {
      const task = await call(token, "POST", `/list/${cfg.listId}/task`, buildTask(b, tag));
      const url = String(task.url || `https://app.clickup.com/t/${task.id}`);
      await prisma.bug.update({ where: { id: b.id }, data: { externalIssueUrl: url } }).catch(() => {});
      res.sent.push({ bugId: b.id, title: b.title, url });
    } catch (e: any) {
      res.failed.push({ bugId: b.id, title: b.title, error: String(e.message).slice(0, 160) });
      if (/401/.test(String(e.message))) break; // token inválido: não adianta insistir
    }
  }
  return res;
}
