jest.mock("../src/config/db", () => ({ prisma: {} }));
import { tableTestScript, TABLE_PROBE_SRC } from "../src/services/table-probe";
import { validateAutomationScript } from "../src/services/script-safety.service";
import { generateForPage } from "../src/services/autopilot-generator.service";

describe("teste de tabelas", () => {
  it("o script gerado passa nas travas de segurança e a sonda é JavaScript válido", () => {
    expect(validateAutomationScript(tableTestScript("/produtos"))).toEqual({ ok: true, reasons: [] });
    // eslint-disable-next-line no-new-func
    expect(() => new Function(`return ${TABLE_PROBE_SRC}`)).not.toThrow();
  });
  it("gera um teste por tela que tem tabela, e só nelas", () => {
    const ctx: any = { baseUrl: "http://x", rules: new Map(), submitForms: false, accessibility: false, performance: false };
    const page: any = { url: "http://x/produtos", title: "Produtos", consoleErrors: [], httpErrors: [], formsFound: 0, linksFound: 0, formInteractions: [], apiErrors: [], tablesFound: 1 };
    expect(generateForPage(page, ctx).map((t) => t.key)).toContain("ap:table:/produtos");
    expect(generateForPage({ ...page, tablesFound: 0 }, ctx).map((t) => t.key)).not.toContain("ap:table:/produtos");
  });
});
