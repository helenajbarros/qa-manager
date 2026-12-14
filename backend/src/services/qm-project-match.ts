/**
 * Acha o projeto do Autopilot que corresponde a um projeto do QA Manager.
 * 1º pelo vínculo (o projeto de destino que foi escolhido em "Enviar ao QA Manager"), 2º pelo nome (igual, sem diferenciar maiúsculas).
 * Só devolve um projeto quando há UM candidato: com mais de um, não chuta.
 */
export interface QmLinkRow { projectId: string; targetProjectId?: number | null; qmProjectId?: number | null }
export interface ProjectRow { id: string; name: string }

export function pickProjectByQm(
  links: QmLinkRow[], projects: ProjectRow[], qmId: number | undefined, name: string,
): { projectId: string | null; by: "link" | "name" | null } {
  if (qmId && Number.isFinite(qmId)) {
    const hits = links.filter((l) => Number(l.targetProjectId) === qmId || Number(l.qmProjectId) === qmId);
    const ids = [...new Set(hits.map((h) => h.projectId))];
    if (ids.length === 1) return { projectId: ids[0], by: "link" };
  }
  const n = String(name || "").trim().toLowerCase();
  if (n) {
    const eq = projects.filter((p) => String(p.name).trim().toLowerCase() === n);
    if (eq.length === 1) return { projectId: eq[0].id, by: "name" };
  }
  return { projectId: null, by: null };
}
