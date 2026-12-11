/**
 * Marca os bugs que uma rodada AUTOMÁTICA (horário ou link de CI/deploy) abriu ou reabriu, para dar para saber de onde vieram.
 * A marca vai em dois lugares: investigationData.origem (para filtrar e ligar o bug à rodada) e uma linha "Origem:" no fim da descrição
 * (para aparecer também quando o bug for enviado ao QA Manager ou ao ClickUp).
 */
import { prisma } from "../config/db";
import { triggerOf } from "./automation-log";

const LABEL: Record<string, string> = { agendado: "agendada, por horário", webhook: "disparada por link de CI/deploy" };

export function originLine(trigger: string, runId: string, when: Date | string): string {
  const d = new Date(when).toLocaleString("pt-BR");
  return `Origem: rodada automática (${LABEL[trigger] || trigger}) de ${d} · rodada ${runId.slice(0, 8)}`;
}

export function withOrigin(inv: any, trigger: string, runId: string, at: Date | string): any {
  const base = inv && typeof inv === "object" && !Array.isArray(inv) ? inv : {};
  return { ...base, origem: { trigger, runId, at: new Date(at).toISOString() } };
}

export function appendOriginLine(description: string, trigger: string, runId: string, when: Date | string): string {
  if ((description || "").includes(`rodada ${runId.slice(0, 8)}`)) return description; // já marcado por esta rodada
  return `${(description || "").trimEnd()}\n\n${originLine(trigger, runId, when)}`;
}

/** Marca os bugs abertos/reabertos nesta rodada. Devolve quantos foram marcados. Rodada manual não marca nada. */
export async function markAutomaticBugs(runId: string): Promise<number> {
  const run: any = await prisma.autopilotRun.findUnique({ where: { id: runId } });
  if (!run) return 0;
  const trigger = triggerOf(run);
  if (trigger === "manual") return 0;
  const bugs: any[] = await prisma.bug.findMany({
    where: { projectId: run.projectId, updatedAt: { gte: run.createdAt }, status: { in: ["OPEN", "REOPENED", "IN_PROGRESS"] as any } },
    take: 500,
  });
  let n = 0;
  for (const b of bugs) {
    if (b.investigationData?.origem?.runId === runId) continue;
    await prisma.bug
      .update({
        where: { id: b.id },
        data: {
          investigationData: withOrigin(b.investigationData, trigger, runId, run.createdAt),
          description: appendOriginLine(b.description || "", trigger, runId, run.createdAt),
        },
      })
      .then(() => { n++; })
      .catch(() => {});
  }
  return n;
}
