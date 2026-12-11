jest.mock("../src/config/db", () => ({ prisma: {} }));
import { looseTextRegex } from "../src/services/case-compiler.service";
describe("texto citado tolerante", () => {
  it("ignora acento, maiúscula e hífen", () => {
    const re = new RegExp(looseTextRegex("Pré-cadastrar usuário"), "i");
    expect(re.test("Pré-cadastrar usuário")).toBe(true);
    expect(re.test("PRE CADASTRAR USUARIO")).toBe(true);
    expect(re.test("Pré-Cadastrar Usuário (novo)")).toBe(true);
    expect(re.test("Cadastrar usuário")).toBe(false);
  });
  it("escapa caracteres especiais", () => {
    expect(new RegExp(looseTextRegex("Salvo (ok)?"), "i").test("Salvo (ok)?")).toBe(true);
  });
});
