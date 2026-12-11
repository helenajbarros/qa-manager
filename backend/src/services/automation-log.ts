/**
 * Execuções que o robô fez SOZINHO (agendadas ou disparadas por webhook/CI) e o "log" legível de cada uma.
 * O log é montado do que a rodada já guarda (etapa, avisos, erro, resultado): não inventa nada.
 */
export interface RunLike {
  id: string;
  status: string;
  phase?: string | null;
  options?: any;
  pagesFound?: number | null;
  totalTests?: number | null;
  passed?: number | null;
  failed?: number | null;
  report?: any;
  errorMessage?: string | null;
  createdAt: Date | string;
  finishedAt?: Date | string | null;
}

export const AUTO_TRIGGERS = ["agendado", "webhook"] as const;

export function triggerOf(run: Pick<RunLike, "options">): "manual" | "agendado" | "webhook" {
  const t = String(run.options?.trigger || "manual");
  return t === "agendado" || t === "webhook" ? t : "manual";
}

export function isAutomatic(run: Pick<RunLike, "options">): boolean {
  return triggerOf(run) !== "manual";
}

const TRIGGER_LABEL: Record<string, string> = { agendado: "agendada (horário)", webhook: "disparada por link (CI/deploy)", manual: "manual" };
const STATUS_LABEL: Record<string, string> = { RUNNING: "em andamento", COMPLETED: "concluída", FAILED: "falhou ao rodar", CANCELLED: "cancelada" };

const fmt = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR") : "—");

export function durationSeconds(run: Pick<RunLike, "createdAt" | "finishedAt">): number | null {
  if (!run.finishedAt) return null;
  const s = (new Date(run.finishedAt).getTime() - new Date(run.createdAt).getTime()) / 1000;
  return Number.isFinite(s) && s >= 0 ? Math.round(s) : null;
}

export function buildRunLog(run: RunLike): string[] {
  const out: string[] = [];
  out.push(`${fmt(run.createdAt)} — Rodada ${TRIGGER_LABEL[triggerOf(run)]} iniciada.`);
  const warnings: string[] = Array.isArray(run.report?.warnings) ? run.report.warnings : [];
  for (const w of warnings.slice(0, 30)) out.push(`Aviso: ${String(w).slice(0, 400)}`);
  if (run.status === "RUNNING") out.push(`Etapa atual: ${run.phase || "rodando…"}`);
  if (run.errorMessage) out.push(`Erro: ${String(run.errorMessage).slice(0, 600)}`);
  if (run.status !== "RUNNING") {
    const dur = durationSeconds(run);
    out.push(
      `${fmt(run.finishedAt)} — Rodada ${STATUS_LABEL[run.status] || run.status.toLowerCase()}` +
        `${run.totalTests != null ? `: ${run.totalTests} teste(s), ${run.passed ?? 0} passaram, ${run.failed ?? 0} falharam` : ""}` +
        `${run.pagesFound ? `, ${run.pagesFound} tela(s) vistas` : ""}${dur != null ? ` em ${dur}s` : ""}.`
    );
  }
  return out;
}

export function summarizeRun(run: RunLike) {
  return {
    id: run.id,
    trigger: triggerOf(run),
    status: run.status,
    phase: run.phase || null,
    createdAt: run.createdAt,
    finishedAt: run.finishedAt || null,
    durationSec: durationSeconds(run),
    totalTests: run.totalTests ?? 0,
    passed: run.passed ?? 0,
    failed: run.failed ?? 0,
    errorMessage: run.errorMessage || null,
    log: buildRunLog(run),
  };
}
