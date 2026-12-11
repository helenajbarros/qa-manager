jest.mock("../src/config/db", () => ({ prisma: {} }));
import { classifyField, normalizeScreenUrl } from "../src/services/pthi-send.service";

describe("envio ao PTHI", () => {
  it("classifica os campos pelo rótulo", () => {
    expect(classifyField("Título do cenário")).toBe("title");
    expect(classifyField("Nome")).toBe("title");
    expect(classifyField("Descrição")).toBe("description");
    expect(classifyField("Passos para executar")).toBe("steps");
    expect(classifyField("Resultado esperado")).toBe("expected");
    expect(classifyField("Prioridade")).toBe("priority");
    expect(classifyField("Módulo")).toBe("module");
    expect(classifyField("Responsável")).toBe("other");
  });
  it("valida o endereço da tela", () => {
    expect(normalizeScreenUrl("")).toBe("");
    expect(normalizeScreenUrl("https://x.com/cenarios")).toBe("https://x.com/cenarios");
    expect(() => normalizeScreenUrl("x.com")).toThrow();
    expect(() => normalizeScreenUrl("https://u:p@x.com")).toThrow();
  });
});
