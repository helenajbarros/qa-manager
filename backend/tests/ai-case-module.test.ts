jest.mock("../src/config/db", () => ({ prisma: {} }));
import { moduleForAiCase } from "../src/services/ai-case-module";

const mods = ["Editais", "Eventos", "Startups", "Geral", "IA · sugeridos", "IA · negativo"];

describe("moduleForAiCase", () => {
  it("usa o módulo real citado no título", () => {
    expect(moduleForAiCase({ title: "Filtrar Editais com data final anterior à inicial" }, mods)).toBe("Editais");
  });
  it("acha o módulo pelo texto dos passos", () => {
    expect(moduleForAiCase({ title: "Valor negativo", steps: [{ action: "Abrir a tela de Startups", expected: "x" }] }, mods)).toBe("Startups");
  });
  it("sem pista vai para Geral, nunca para um módulo 'IA ·'", () => {
    expect(moduleForAiCase({ title: "Campo obrigatório vazio" }, mods)).toBe("Geral");
    expect(moduleForAiCase({ title: "Campo sugeridos negativo" }, ["IA · sugeridos"])).toBe("Geral");
  });
});
