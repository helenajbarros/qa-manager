jest.mock("../src/config/db", () => ({ prisma: {} }));
import { computeCoverage } from "../src/services/coverage";

describe("cobertura e risco", () => {
  const pages: any[] = [
    { url: "http://x/", title: "Início" },
    { url: "http://x/clientes", title: "Clientes", forms: 1, apiErrors: [{}, {}], consoleErrors: 1 },
    { url: "http://x/ajuda", title: "Ajuda" },
  ];
  const tests = [
    { key: "ap:smoke:/", status: "PASSED" },
    { key: "ap:smoke:/clientes", status: "PASSED" },
    { key: "ap:form:/clientes:0", status: "FAILED" },
  ];
  const c = computeCoverage(pages, tests, "http://x");
  it("calcula percentual e telas sem teste", () => {
    expect(c.pagesTotal).toBe(3);
    expect(c.pagesTested).toBe(2);
    expect(c.percent).toBe(67);
    expect(c.untested).toEqual(["/ajuda"]);
  });
  it("ordena por risco: tela com falha e erros de API primeiro", () => {
    expect(c.byPage[0].path).toBe("/clientes");
    expect(c.byPage[0].level).toBe("alto");
    expect(c.byPage[0].reasons.join(" ")).toMatch(/falhando.*API/);
    expect(c.byPage.find((p) => p.path === "/")!.level).toBe("baixo");
  });
});
