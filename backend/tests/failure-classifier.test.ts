import { classifyFailure } from "../src/services/failure-classifier";

describe("classifyFailure", () => {
  it("ambiente", () => {
    expect(classifyFailure("page.goto: net::ERR_CONNECTION_REFUSED at http://x").category).toBe("ambiente");
    expect(classifyFailure("getaddrinfo ENOTFOUND x.com").category).toBe("ambiente");
    expect(classifyFailure("", [{ status: 503 }]).category).toBe("ambiente");
  });
  it("teste desatualizado", () => {
    expect(classifyFailure("locator.click: Timeout 15000ms exceeded.\nwaiting for locator('#x')").category).toBe("teste");
  });
  it("sistema vence seletor quando há erro de API/JS", () => {
    expect(classifyFailure("Erro JS: x is not defined\nwaiting for locator('#x')").category).toBe("sistema");
    expect(classifyFailure("waiting for locator('#x')", [{ status: 500 }]).category).toBe("sistema");
    expect(classifyFailure("expect(received).toBe(expected)").category).toBe("sistema");
  });
});

describe("falha de login automático", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { classifyFailure } = require("../src/services/failure-classifier");
  it("não é bug da tela: é ambiente/acesso", () => {
    const c = classifyFailure("Login automático falhou, o teste não foi executado: Login provavelmente falhou", []);
    expect(c.category).toBe("ambiente");
    expect(c.reason).toMatch(/login automático/i);
  });
});
