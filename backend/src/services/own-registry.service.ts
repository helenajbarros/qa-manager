import { prisma } from "../config/db";

/**
 * Registro do que o robô criou no sistema testado (itens com a tag): tela, texto, 1ª e última vez vistos.
 * Alimentado pela conferência no fim de cada rodada que grava dados; serve para você saber o que existe no sistema e limpar depois.
 */
export interface OwnEntry { key: string; url: string; text: string; firstSeen: string; lastSeen: string; runId?: string; gone?: boolean }
const KIND = "own-items";
const NAME = "registry";

const keyOf = (url: string, text: string) => `${url}|${text.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 120)}`;

/** Junta o que a rodada viu ao registro (puro, para teste). `visited` = telas conferidas nesta rodada: o que sumiu delas fica "não encontrado mais". */
export function mergeOwn(prev: OwnEntry[], found: { url: string; text: string }[], visited: string[], runId: string | undefined, now = new Date().toISOString()): OwnEntry[] {
  const map = new Map(prev.map((e) => [e.key, { ...e }]));
  const seen = new Set<string>();
  for (const f of found) {
    const k = keyOf(f.url, f.text);
    seen.add(k);
    const cur = map.get(k);
    if (cur) { cur.lastSeen = now; cur.gone = false; cur.runId = runId; }
    else map.set(k, { key: k, url: f.url, text: f.text.trim().slice(0, 200), firstSeen: now, lastSeen: now, runId });
  }
  const vis = new Set(visited);
  for (const e of map.values()) if (!seen.has(e.key) && vis.has(e.url)) e.gone = true;
  return [...map.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)).slice(0, 500);
}

export async function loadOwn(projectId: string): Promise<OwnEntry[]> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: KIND, name: NAME } } }).catch(() => null);
  return ((row?.data as any)?.items as OwnEntry[]) || [];
}

export async function recordOwn(projectId: string, found: { url: string; text: string }[], visited: string[], runId?: string): Promise<OwnEntry[]> {
  const items = mergeOwn(await loadOwn(projectId), found, visited, runId);
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: KIND, name: NAME } },
    update: { data: { items } as any },
    create: { projectId, kind: KIND, name: NAME, data: { items } as any, source: "robo", confirmed: true },
  });
  return items;
}

export async function forgetOwn(projectId: string) {
  await prisma.testData.deleteMany({ where: { projectId, kind: KIND, name: NAME } });
}
