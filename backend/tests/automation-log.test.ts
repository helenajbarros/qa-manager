jest.mock("../src/config/db", () => ({ prisma: {} }));
import { isAutomatic, triggerOf, buildRunLog, summarizeRun, durationSeconds } from "../src/services/automation-log";

const base: any = { id: "r1", status: "COMPLETED", options: { trigger: "webhook" }, totalTests: 24, passed: 22, failed: 2, pagesFound: 8, createdAt: "2026-12-08T20:00:00Z", finishedAt: "2026-12-08T20:03:30Z", report: { warnings: ["Rodada feita COMO o perfil “Gestor”."] } };

describe("execuções automáticas", () => {
  it("só agendada e webhook contam como automáticas", () => {
    expect(isAutomatic({ options: { trigger: "webhook" } })).toBe(true);
    expect(isAutomatic({ options: { trigger: "agendado" } })).toBe(true);
    expect(isAutomatic({ options: { trigger: "manual" } })).toBe(false);
    expect(isAutomatic({ options: null })).toBe(false);
    expect(triggerOf({ options: { trigger: "qualquer" } })).toBe("manual");
  });
  it("duração em segundos", () => {
    expect(durationSeconds(base)).toBe(210);
    expect(durationSeconds({ createdAt: base.createdAt, finishedAt: null })).toBeNull();
  });
  it("log legível: início, avisos e resultado", () => {
    const log = buildRunLog(base);
    expect(log[0]).toContain("disparada por link");
    expect(log.some((l) => l.startsWith("Aviso: Rodada feita COMO o perfil"))).toBe(true);
    expect(log[log.length - 1]).toContain("concluída: 24 teste(s), 22 passaram, 2 falharam, 8 tela(s) vistas em 210s");
  });
  it("rodada em andamento mostra a etapa; falha mostra o erro", () => {
    expect(buildRunLog({ ...base, status: "RUNNING", finishedAt: null, phase: "Explorando…" }).join("\n")).toContain("Etapa atual: Explorando…");
    const f = buildRunLog({ ...base, status: "FAILED", errorMessage: "Servidor do sistema fora do ar" });
    expect(f.join("\n")).toContain("Erro: Servidor do sistema fora do ar");
    expect(f[f.length - 1]).toContain("falhou ao rodar");
  });
  it("o resumo não vaza o token nem as opções", () => {
    const s: any = summarizeRun({ ...base, report: {}, options: { trigger: "webhook", profile: "Gestor", token: "segredo-123" } });
    expect(JSON.stringify(s)).not.toMatch(/profile|Gestor|segredo-123/i);
    expect(s.trigger).toBe("webhook");
  });
});

import { originLine, withOrigin, appendOriginLine } from "../src/services/automation-tag";
describe("marca de origem nos bugs", () => {
  it("linha de origem diz de onde veio e qual rodada", () => {
    const l = originLine("webhook", "abcdef12-0000-0000-0000-000000000000", "2026-12-08T20:00:00Z");
    expect(l).toContain("disparada por link de CI/deploy");
    expect(l).toContain("rodada abcdef12");
  });
  it("não duplica a linha para a mesma rodada e preserva o resto dos dados", () => {
    const once = appendOriginLine("texto do bug", "agendado", "abcdef12-0000", "2026-12-08T20:00:00Z");
    expect(once).toContain("texto do bug\n\nOrigem: rodada automática (agendada, por horário)");
    expect(appendOriginLine(once, "agendado", "abcdef12-0000", "2026-12-08T20:00:00Z")).toBe(once);
    const inv = withOrigin({ consoleLogs: ["x"] }, "agendado", "r1", "2026-12-08T20:00:00Z");
    expect(inv.consoleLogs).toEqual(["x"]);
    expect(inv.origem).toMatchObject({ trigger: "agendado", runId: "r1" });
    expect(withOrigin(null, "webhook", "r2", "2026-12-08T20:00:00Z").origem.runId).toBe("r2");
  });
});
