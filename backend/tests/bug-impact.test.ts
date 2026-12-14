jest.mock("../src/config/db", () => ({ prisma: {} }));
import { impactLines, whenLines, upsertImpact, IMPACT_HEADER } from "../src/services/bug-impact";
import { HISTORY_HEADER } from "../src/services/bug-history";

describe("impacto e quando começou", () => {
  const bug = { title: "Listar avisos", module: "Notificações", error: "HTTP 400 em /api/notices/list" };
  it("diz quem, quanto e onde", () => {
    const l = impactLines(bug, [bug, { title: "Abrir painel", module: "Notificações", error: "HTTP 400 em /api/notices/list" }, { title: "Outro", module: "Usuários", error: "x" }], 10, "gestor");
    expect(l[0]).toContain("gestor");
    expect(l.join("\n")).toContain("mais 1 teste");
    expect(l.join("\n")).toContain("2 de 10");
  });
  it("quando: passou antes e mudanças", () => {
    const l = whenLines(new Date("2026-10-23T10:00:00Z"), new Date("2026-10-26T10:00:00Z"), ["tela nova /avisos"]);
    expect(l.join("\n")).toContain("passou pela última vez");
    expect(l.join("\n")).toContain("tela nova /avisos");
    expect(l.join("\n")).toContain("Correlação, não prova");
  });
  it("nunca passou e sem mudanças", () => {
    expect(whenLines(null, new Date(), [])[0]).toContain("nunca passou");
    expect(whenLines(new Date("2026-10-23"), new Date("2026-10-26"), []).join("")).toContain("não viu mudança");
  });
  it("insere antes do histórico e atualiza sem duplicar", () => {
    const base = `descrição\n\n${HISTORY_HEADER}\n• nota\n\n— Gerado automaticamente pelo QA Autopilot.`;
    const a = upsertImpact(base, ["• Quem: x"]);
    expect(a.indexOf(IMPACT_HEADER)).toBeLessThan(a.indexOf(HISTORY_HEADER));
    const b = upsertImpact(a, ["• Quem: y"]);
    expect(b.split(IMPACT_HEADER).length).toBe(2);
    expect(b).toContain("• Quem: y");
    expect(b).not.toContain("• Quem: x");
    expect(b).toContain(HISTORY_HEADER);
  });
});
