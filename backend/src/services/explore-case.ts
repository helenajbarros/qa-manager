/**
 * Bug achado na exploração não tem caso de teste. Aqui o robô cria o caso do cenário (ou reaproveita
 * o que já existe) e liga o bug a ele, para o erro entrar no reteste e no ciclo.
 * Usa a MESMA chave do teste "Página X — carrega sem erros" do gerador: se ele já existe, só liga; se não existe,
 * cria, e a próxima rodada do Autopilot completa o roteiro automático em cima dele (sem duplicar).
 */
const KEY_TAG = "ap-key:";

export interface ExploreCaseDb {
  testCase: {
    findMany(args: any): Promise<any[]>;
    create(args: any): Promise<any>;
  };
}

export async function ensureCaseForExploredPage(
  db: ExploreCaseDb,
  a: { projectId: string; pagePath: string; module: string; url: string; errorSummary?: string }
): Promise<{ id: string; created: boolean }> {
  const key = `ap:smoke:${a.pagePath}`;
  const keyTag = `${KEY_TAG}${key}`;
  const found = await db.testCase.findMany({ where: { projectId: a.projectId, tags: { has: keyTag }, status: { not: "DEPRECATED" } }, take: 1 });
  if (found[0]) return { id: found[0].id, created: false };
  const tc = await db.testCase.create({
    data: {
      projectId: a.projectId,
      title: `Página ${a.pagePath} — carrega sem erros`,
      module: a.module,
      type: "SMOKE",
      priority: "MEDIUM",
      status: "READY",
      preconditions: "Caso criado pelo robô a partir de um bug achado na exploração, que não tinha caso de teste.",
      steps: [
        { action: `Acessar ${a.pagePath}`, expected: "Página carregada (status < 400)" },
        { action: "Observar console e rede", expected: a.errorSummary ? `Sem o erro encontrado na exploração: ${a.errorSummary.slice(0, 160)}` : "Sem erro de JavaScript nem HTTP 5xx" },
      ],
      isAutomated: false,
      tags: ["autopilot", "smoke", "exploratorio", keyTag],
    },
  });
  return { id: tc.id, created: true };
}
