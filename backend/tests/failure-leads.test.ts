import { buildLeads, formatProbableCause } from "../src/services/failure-leads";

describe("pistas para investigar", () => {
  it("5xx na API: indício concreto, log do backend e confiança alta", () => {
    const l = buildLeads({ errorMessage: "HTTP 500 em /api/orders", networkErrors: [{ url: "https://x.com/api/orders?id=9", status: 500, method: "POST" }] });
    expect(l.confidence).toBe("alta");
    expect(l.evidence[0]).toContain("POST /api/orders?… respondeu HTTP 500");
    expect(l.whereToLook.join(" ")).toMatch(/Log do backend/);
  });

  it("erro de JavaScript aponta o console", () => {
    const l = buildLeads({ consoleLogs: ["TypeError: Cannot read properties of undefined (reading 'name')"] });
    expect(l.evidence[0]).toContain("Cannot read properties");
    expect(l.whereToLook.join(" ")).toMatch(/Console do navegador/);
  });

  it("verificação que não bateu mostra esperado e recebido", () => {
    const l = buildLeads({ errorMessage: "Expected substring: \"Salvo com sucesso\"\nReceived string: \"Erro ao salvar\"" });
    expect(l.evidence[0]).toMatch(/Salvo com sucesso.*Erro ao salvar/);
    expect(l.whereToLook.join(" ")).toMatch(/requisito/);
  });

  it("elemento não encontrado sem outra pista = confiança baixa e manda ver o print", () => {
    const l = buildLeads({ errorMessage: "locator('#salvar'): waiting for locator('#salvar') Timeout 5000ms exceeded" });
    expect(l.confidence).toBe("baixa");
    expect(l.evidence[0]).toContain("#salvar");
    expect(l.whereToLook.join(" ")).toMatch(/desatualizado/);
  });

  it("formatação junta causa, indícios, onde olhar e confiança; sem IA também funciona", () => {
    const l = buildLeads({ networkErrors: [{ url: "/api/a", status: 403 }] });
    const t = formatProbableCause(null, l);
    expect(t).toMatch(/Indícios:/);
    expect(t).toMatch(/Onde investigar primeiro:/);
    expect(t).toMatch(/Confiança: média/);
    expect(formatProbableCause({ probableCause: "Falta permissão", affectedArea: "Autenticação" }, l)).toMatch(/^Falta permissão\nÁrea provável: Autenticação/);
  });
});
