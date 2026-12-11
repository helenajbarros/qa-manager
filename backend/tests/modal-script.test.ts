jest.mock("../src/config/db", () => ({ prisma: {} }));
import { compileCase } from "../src/services/case-compiler.service";
describe("script do resultado esperado com título de janela", () => {
  it("é JavaScript válido e mostra o que havia na tela", () => {
    const kb: any = { pages: [], menu: [] };
    const r = compileCase({ title: "t", steps: [{ action: "Clicar em Novo Integrante", expected: 'Modal "Pré-cadastrar usuário" abre' }] }, kb, new Map(), "http://x");
    expect(r.script).toContain("Na tela apareciam estes títulos/janelas");
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    expect(() => new AsyncFn("page", "expect", "BASE_URL", "stepShot", r.script)).not.toThrow();
  });
});
