import { prisma } from "../config/db";
import type { Verdict } from "./ai-judge";

/** Memória dos veredictos da IA: se a tela final é igual à da última vez, reaproveita (não gasta IA) e não repete o achado. */
export async function loadVerdicts(projectId: string): Promise<Map<string, { hash: string; verdict: Verdict }>> {
  const m = new Map<string, { hash: string; verdict: Verdict }>();
  try {
    const rows = await prisma.testData.findMany({ where: { projectId, kind: "memory", name: { startsWith: "verdict:" } } });
    for (const r of rows as any[]) if (r.data?.type === "verdict" && r.data.verdict) m.set(String(r.name).slice(8), { hash: String(r.data.hash || ""), verdict: r.data.verdict });
  } catch {
    /* sem memória: julga de novo */
  }
  return m;
}

export async function saveVerdict(projectId: string, testCaseId: string, hash: string, verdict: Verdict) {
  const data = { type: "verdict", hash, verdict } as any;
  try {
    await prisma.testData.upsert({
      where: { projectId_kind_name: { projectId, kind: "memory", name: `verdict:${testCaseId}` } },
      update: { data },
      create: { projectId, kind: "memory", name: `verdict:${testCaseId}`, data, source: "robo" },
    });
  } catch {
    /* não derruba a rodada */
  }
}
