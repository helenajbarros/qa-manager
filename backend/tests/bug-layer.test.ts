import { layerLabel, bugTitle } from "../src/services/bug-writer";
describe("camada do bug no título", () => {
  it("5xx = BACK-END, 4xx = API, JS = FRONT-END", () => {
    expect(layerLabel({ errorMessage: "HTTP 500 em /api/x" })).toBe("BACK-END");
    expect(layerLabel({ errorMessage: "HTTP 400 em /api/notices/list" })).toBe("API");
    expect(layerLabel({ errorMessage: "Erro JS: TypeError x is undefined" })).toBe("FRONT-END");
    expect(layerLabel({ errorMessage: "Resultado esperado não ocorreu: Tabela" })).toBe("FRONT-END");
    expect(layerLabel({ errorMessage: "alguma coisa estranha" })).toBeNull();
  });
  it("502/503/504 não é camada (é ambiente)", () => {
    expect(layerLabel({ errorMessage: "HTTP 503 em /x" })).toBeNull();
  });
  it("entra no título", () => {
    const t = bugTitle({ module: "Usuários", testTitle: "Listar", errorMessage: "HTTP 400 em /api/a", label: "API", severity: "MAJOR", priority: "MEDIUM" } as any);
    expect(t).toContain("[API]");
  });
});
