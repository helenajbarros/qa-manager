/** "Telas para sempre visitar": endereços (/startups) ou nomes de menu (Editais) que o robô abre em toda rodada, por projeto. */
import { prisma } from "../config/db";

const MAX = 60;

export function parseVisitItems(raw: unknown): string[] {
  const lines = Array.isArray(raw) ? raw : String(raw ?? "").split(/[\n;,]+/);
  const out: string[] = [];
  for (const l of lines) {
    const t = String(l ?? "").replace(/^["'“”\s]+|["'“”\s]+$/g, "").trim().slice(0, 200);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX) break;
  }
  return out;
}

/** Separa o que é endereço (começa com / ou http) do que é nome de menu. */
export function splitVisit(items: string[]): { urls: string[]; labels: string[] } {
  const urls: string[] = [];
  const labels: string[] = [];
  for (const i of items) (/^(https?:\/\/|\/)/i.test(i) ? urls : labels).push(i);
  return { urls, labels };
}

export async function loadVisitScreens(projectId: string): Promise<string[]> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: "scope", name: "visit-screens" } } }).catch(() => null);
  return parseVisitItems((row?.data as any)?.items || []);
}

export async function saveVisitScreens(projectId: string, raw: unknown): Promise<string[]> {
  const items = parseVisitItems(raw);
  if (!items.length) {
    await prisma.testData.deleteMany({ where: { projectId, kind: "scope", name: "visit-screens" } });
    return [];
  }
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "scope", name: "visit-screens" } },
    create: { projectId, kind: "scope", name: "visit-screens", data: { items } as any, source: "manual" },
    update: { data: { items } as any },
  });
  return items;
}
