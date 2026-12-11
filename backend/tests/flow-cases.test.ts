jest.mock("../src/config/db", () => ({ prisma: {} }));
import { casesFromFlows } from "../src/services/flow-cases";
import { compileCase, buildKnowledge } from "../src/services/case-compiler.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

const field = (label: string, name = label.toLowerCase()) => ({ selector: `#${name}`, tag: "input", type: "text", name, id: name, label, placeholder: "", ariaLabel: "", required: false, visible: true });
const pages: any[] = [
  { url: "http://x/cadastro", title: "Cadastro", consoleErrors: [], httpErrors: [], formsFound: 0, linksFound: 0, formInteractions: [], apiErrors: [], fields: [field("Nome completo", "nome"), field("E-mail", "email")],
    flow: [
      { fields: [field("Nome completo", "nome")], advance: { label: "Próximo", selector: "button" }, urlAfter: "http://x/cadastro/etapa2", apiErrors: [], consoleErrors: [] },
      { fields: [field("E-mail", "email")], advance: { label: "Salvar", selector: "button" }, apiErrors: [], consoleErrors: [] },
    ] },
  { url: "http://x/sobre", title: "Sobre", consoleErrors: [], httpErrors: [], formsFound: 0, linksFound: 0, formInteractions: [], apiErrors: [] },
];

describe("fluxos viram casos legíveis", () => {
  const cases = casesFromFlows(pages, "http://x");
  it("gera um caso por tela com fluxo, em português", () => {
    expect(cases).toHaveLength(1);
    expect(cases[0].title).toBe("Fluxo: Cadastro (/cadastro)");
    expect(cases[0].steps.map((s) => s.action)).toEqual(["Acessar /cadastro", "Preencher o campo Nome completo", "Clicar em Próximo", "Preencher o campo E-mail", "Clicar em Salvar"]);
    expect(cases[0].steps[2].expected).toBe("Abre a tela /cadastro/etapa2");
    expect(cases[0].steps[4].expected).toBe("Sem erros");
  });
  it("o compilador entende o caso gerado e o script passa nas travas", () => {
    const kb = buildKnowledge(pages, "http://x");
    const r = compileCase(cases[0], kb, new Map(), "http://x");
    expect(r.notes).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.script).toContain("page.fill(\"#nome\"");
    expect(r.script).toContain("cadastro\\/etapa2");
    expect(validateAutomationScript(r.script)).toEqual({ ok: true, reasons: [] });
  });
});
