import { normalizeBaseUrl, stripTrailingSlash } from "../src/utils/url";

describe("normalizeBaseUrl", () => {
  it.each([
    ["https://meusite.com/", "https://meusite.com"],
    ["  https://meusite.com//  ", "https://meusite.com"],
    ["meusite.com", "https://meusite.com"],
    ["localhost:3000", "http://localhost:3000"],
    ["127.0.0.1:8080/app/", "http://127.0.0.1:8080/app"],
    ["http://192.168.0.10:5173", "http://192.168.0.10:5173"],
  ])("normaliza %s", (entrada, esperado) => {
    expect(normalizeBaseUrl(entrada)).toBe(esperado);
  });

  it("devolve null para vazio/ausente", () => {
    expect(normalizeBaseUrl("")).toBeNull();
    expect(normalizeBaseUrl("   ")).toBeNull();
    expect(normalizeBaseUrl(undefined)).toBeNull();
    expect(normalizeBaseUrl(null)).toBeNull();
  });

  it("recusa URL inválida e protocolos que não são http(s)", () => {
    expect(() => normalizeBaseUrl("http://")).toThrow(/inválida/i);
    expect(() => normalizeBaseUrl("ftp://servidor.com")).toThrow(/http/);
    expect(() => normalizeBaseUrl("javascript://x")).toThrow();
  });
});

describe("stripTrailingSlash", () => {
  it("remove barras do fim e trata vazio", () => {
    expect(stripTrailingSlash("https://x.com///")).toBe("https://x.com");
    expect(stripTrailingSlash("")).toBeUndefined();
    expect(stripTrailingSlash(null)).toBeUndefined();
  });
});
