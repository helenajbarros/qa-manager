jest.mock("../src/config/db", () => ({ prisma: {} }));
import { normalizeUrl } from "../src/services/exploratory.service";
import { patchContext } from "../src/services/browser-compat";
import { generateLoginTests } from "../src/services/autopilot-generator.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

describe("rastreamento", () => {
  it("trata http://x e http://x/ como a mesma página e ignora #âncora", () => {
    expect(normalizeUrl("http://127.0.0.1:4545")).toBe(normalizeUrl("http://127.0.0.1:4545/"));
    expect(normalizeUrl("http://a.com/x#topo")).toBe("http://a.com/x");
    expect(normalizeUrl("não é url#a")).toBe("não é url");
  });
});

describe("compatibilidade tsx/Playwright", () => {
  it("define __name nas páginas (evita 'ReferenceError: __name is not defined' no page.evaluate)", async () => {
    const addInitScript = jest.fn().mockResolvedValue(undefined);
    const ctx: any = { addInitScript };
    await patchContext(ctx);
    expect(addInitScript).toHaveBeenCalledWith(expect.stringContaining("__name"));
    // o script injetado realmente define a função
    const win: any = {};
    new Function("window", addInitScript.mock.calls[0][0])(win);
    expect(win.__name((x: number) => x)(2)).toBe(2);
  });
});

describe("login sem seletor estável no botão", () => {
  const form: any = {
    index: 0,
    hasPassword: true,
    submitSelector: 'button:has-text("Entrar")',
    fields: [
      { selector: '[id="email"]', tag: "input", type: "email", visible: true },
      { selector: '[id="senha"]', tag: "input", type: "password", visible: true },
    ],
  };
  const tests = generateLoginTests("http://x.com/login", [form], { baseUrl: "http://x.com", rules: new Map(), submitForms: true, profile: "admin" } as any);
  it("gera os 3 testes de login e passam na validação de segurança", () => {
    expect(tests.map((t) => t.key)).toEqual(["ap:login:vazio", "ap:login:senha-errada", "ap:login:valido"]);
    for (const t of tests) expect(validateAutomationScript(t.script.replace(/\{\{[^}]+\}\}/g, "x")).ok).toBe(true);
  });
  it("senha errada aceita 'segue na URL de login' ou mensagem de erro, não só o campo de senha", () => {
    const s = tests[1].script;
    expect(s).toContain('page.url().includes("/login")');
    expect(s).toContain("[role=\"alert\"]");
  });
});
