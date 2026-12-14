import { prisma } from "../config/db";
import { HISTORY_HEADER, relatedKey, errorSignature } from "./bug-history";

/**
 * "IMPACTO E QUANDO COMEÇOU": duas perguntas que um QA sênior responde no bug — quem/quanto isso afeta e depois de qual mudança começou.
 * É uma LEITURA do que o robô viu (esta rodada e o histórico), sem inventar: o que ele não sabe vira campo para o QA completar.
 */
export const IMPACT_HEADER = "IMPACTO E QUANDO COMEÇOU";
const FOOTER = "— Gerado automaticamente pelo QA Autopilot.";
const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export interface FailedLite { title: string; module?: string | null; error?: string | null }

/** Quem / quanto / onde — a partir da rodada (puro, para teste). */
export function impactLines(bug: FailedLite, failed: FailedLite[], totalInModule: number, profile?: string | null): string[] {
  const out: string[] = [];
  out.push(`• Quem: ${profile ? `perfil “${profile}”` : "o perfil desta rodada"}; outros perfis com acesso à tela podem sofrer o mesmo.`);
  const key = relatedKey(bug.error) || errorSignature(bug.error);
  const same = failed.filter((f) => f.title !== bug.title && key && (relatedKey(f.error) === key || errorSignature(f.error) === key));
  if (same.length) out.push(`• Quanto: o mesmo erro apareceu em mais ${same.length} teste(s) desta rodada: ${same.slice(0, 5).map((s) => clip(s.title, 70)).join("; ")}${same.length > 5 ? "…" : ""}.`);
  else out.push("• Quanto: só este teste teve esse erro nesta rodada.");
  const mod = bug.module || "Geral";
  const inMod = failed.filter((f) => (f.module || "Geral") === mod).length;
  if (totalInModule > 0) out.push(`• Onde: no módulo ${mod}, ${inMod} de ${totalInModule} teste(s) falharam nesta rodada.`);
  return out;
}

/** Última vez que passou, primeira falha depois disso e o que mudou no sistema nesse intervalo (puro, para teste). */
export function whenLines(lastPass: Date | null, firstFail: Date | null, changes: string[]): string[] {
  if (!firstFail) return [];
  if (!lastPass) return ["• Quando: este teste nunca passou desde que o robô o conhece — pode ser um problema antigo ou um caso mal escrito. Confirme manualmente."];
  const out = [`• Quando: passou pela última vez em ${fmt(lastPass)} e falha desde ${fmt(firstFail)}.`];
  out.push(changes.length
    ? `• Depois de qual mudança: nesse intervalo o robô viu no sistema — ${changes.slice(0, 6).join("; ")}. (Correlação, não prova: confirme com quem fez o deploy.)`
    : "• Depois de qual mudança: o robô não viu mudança de telas, menu ou campos nesse intervalo. Pergunte ao time o que foi publicado entre essas datas.");
  return out;
}

/** Troca a seção se já existe; senão entra antes do histórico de retestes ou do rodapé (puro, para teste). */
export function upsertImpact(description: string, lines: string[]): string {
  const section = `${IMPACT_HEADER}\n${lines.join("\n")}\n(Estimativa do robô; o impacto real quem confirma é o QA: quem é afetado? ____)`;
  let desc = String(description || "");
  const at = desc.indexOf(IMPACT_HEADER);
  if (at !== -1) {
    const after = [desc.indexOf(HISTORY_HEADER, at + 1), desc.lastIndexOf(FOOTER)].filter((i) => i > at).sort((a, b) => a - b)[0];
    return `${desc.slice(0, at)}${section}${after !== undefined ? `\n\n${desc.slice(after)}` : ""}`;
  }
  const hist = desc.indexOf(HISTORY_HEADER);
  const foot = desc.lastIndexOf(FOOTER);
  const pos = hist !== -1 ? hist : foot;
  if (pos === -1) return `${desc}\n\n${section}`;
  return `${desc.slice(0, pos).trimEnd()}\n\n${section}\n\n${desc.slice(pos)}`;
}

/** Para cada falha desta rodada que tem bug: acrescenta/atualiza a seção na descrição do bug. Best-effort. */
export async function enrichBugImpact(projectId: string, tests: any[], profile?: string | null): Promise<number> {
  const failed = tests.filter((t) => t.status === "FAILED" && t.category !== "ambiente");
  const lite: FailedLite[] = failed.map((t) => ({ title: t.title, module: t.module, error: t.error }));
  const modTotals = new Map<string, number>();
  for (const t of tests) modTotals.set(t.module || "Geral", (modTotals.get(t.module || "Geral") || 0) + 1);
  let done = 0;
  for (const t of failed) {
    if (!t.bugId || !t.testCaseId) continue;
    try {
      const bug = await prisma.bug.findUnique({ where: { id: t.bugId }, select: { description: true } });
      if (!bug) continue;
      const lines = impactLines({ title: t.title, module: t.module, error: t.error }, lite, modTotals.get(t.module || "Geral") || 0, profile);
      // histórico de execuções do caso: última vez que passou e primeira falha depois dela
      const execs = await prisma.execution.findMany({ where: { testCaseId: t.testCaseId, status: { in: ["PASSED", "FAILED"] } }, orderBy: { executedAt: "asc" }, select: { status: true, executedAt: true }, take: 200 });
      let lastPass: Date | null = null, firstFail: Date | null = null;
      for (const e of execs as any[]) {
        if (e.status === "PASSED") { lastPass = e.executedAt; firstFail = null; }
        else if (!firstFail) firstFail = e.executedAt;
      }
      let changes: string[] = [];
      if (lastPass && firstFail) {
        const runs = await prisma.autopilotRun.findMany({ where: { projectId, status: "COMPLETED", createdAt: { gt: lastPass } }, orderBy: { createdAt: "asc" }, take: 12, select: { report: true } });
        for (const r of runs as any[]) {
          const n = r.report?.novelties;
          if (!n) continue;
          for (const x of n.newPages || []) changes.push(`tela nova ${x}`);
          for (const x of n.removedPages || []) changes.push(`tela removida ${x}`);
          for (const x of n.newMenu || []) changes.push(`menu novo ${x}`);
          for (const x of n.removedMenu || []) changes.push(`menu removido ${x}`);
          for (const x of (n.newFields || []).slice(0, 4)) changes.push(`campo novo ${typeof x === "string" ? x : x?.label || x?.name || ""}`.trim());
        }
        changes = [...new Set(changes)];
      }
      lines.push(...whenLines(lastPass, firstFail, changes));
      const next = upsertImpact(bug.description, lines);
      if (next !== bug.description) { await prisma.bug.update({ where: { id: t.bugId }, data: { description: next } }); done++; }
    } catch { /* só um extra */ }
  }
  return done;
}
