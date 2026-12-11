jest.mock("../src/config/db", () => ({ prisma: {} }));
import { renderClientReport, collectIssues } from "../src/services/client-report.service";

const report = {
  tests: [
    { title: "Cadastro salva", module: "Clientes", status: "FAILED", change: "regressao", category: "sistema", error: "Erro de servidor: HTTP 500" },
    { title: "Botão antigo", module: "Clientes", status: "FAILED", category: "teste", error: "waiting for locator" },
    { title: "Fora do ar", module: "Geral", status: "FAILED", category: "ambiente", error: "ERR_CONNECTION_REFUSED" },
    { title: "Home carrega", module: "Geral", status: "PASSED" },
  ],
  pages: [{ title: "Clientes", url: "http://x/clientes", apiErrors: [{ url: "/api/clientes", status: 500, method: "POST" }] }],
  intelligence: { smells: [{ path: "/carrinho", smells: [{ severity: "alto", message: "Aparece undefined", evidence: "Olá, undefined" }] }], tables: [{ path: "/produtos", issues: [{ message: "Ordenar por Valor não ordena" }] }], aiReview: [] },
  security: [{ severity: "alto", where: "cookie session", message: "Cookie sem HttpOnly" }],
  access: { findings: [{ severity: "info", message: "/ajuda abre sem login" }, { severity: "alto", message: 'Perfil "comum" abriu /admin' }] },
  coverage: { percent: 80, byPage: [{ path: "/clientes", title: "Clientes", tests: 2, failed: 1, level: "alto" }] },
  warnings: ["Algo <importante> & útil"],
};

describe("relatório do cliente", () => {
  it("ordena por prioridade, ignora ambiente e informativos", () => {
    const issues = collectIssues(report);
    expect(issues[0].level).toBe("Alta");
    expect(issues.map((i) => i.title).join("|")).not.toMatch(/Fora do ar|abre sem login/);
    expect(issues.find((i) => i.title === "Botão antigo")!.level).toBe("Baixa");
    expect(issues.some((i) => i.area === "API")).toBe(true);
    expect(issues.some((i) => i.area === "Tabelas")).toBe(true);
  });
  it("gera HTML completo e escapa o conteúdo", () => {
    const html = renderClientReport({ project: { name: "Loja <X>", baseUrl: "http://x" }, run: { createdAt: new Date(), finishedAt: new Date(), passed: 1, failed: 3, totalTests: 4, pagesFound: 5, report } });
    expect(html).toContain("Relatório de testes");
    expect(html).toContain("25%");
    expect(html).toContain("Loja &lt;X&gt;");
    expect(html).toContain("Algo &lt;importante&gt; &amp; útil");
    expect(html).not.toContain("<importante>");
    expect(html).toContain("Cobertura por tela");
    expect(html).toContain("Há problemas importantes");
  });
  it("rodada limpa diz que não há problemas", () => {
    const html = renderClientReport({ project: { name: "P" }, run: { createdAt: new Date(), passed: 3, failed: 0, totalTests: 3, pagesFound: 2, report: { tests: [{ status: "PASSED", title: "a" }] } } });
    expect(html).toContain("Nenhum problema relevante");
  });
});
