import { validateAutomationScript, stripLiterals } from "../src/services/script-safety.service";

describe("validateAutomationScript", () => {
  it("aceita um script típico de gravação", () => {
    const script = `
      await page.goto(BASE_URL + "/login");
      await page.fill('[data-testid="email"]', 'qa@teste.com');
      await page.click('role=button[name="Entrar"]');
      await stepShot('depois do login');
      expect(page.url()).toMatch(/\\/dashboard/);
    `;
    expect(validateAutomationScript(script)).toEqual({ ok: true, reasons: [] });
  });

  it("não considera texto entre aspas (ex.: digitar 'process' num campo)", () => {
    const v = validateAutomationScript(`await page.fill('#busca', 'process require eval');`);
    expect(v.ok).toBe(true);
  });

  it("ignora palavras proibidas em comentários", () => {
    const v = validateAutomationScript(`// não usar process.env aqui\nawait page.goto(BASE_URL);`);
    expect(v.ok).toBe(true);
  });

  it.each([
    ["process.env.JWT_SECRET", "process"],
    ["const fs = require('fs');", "require"],
    ["await import('fs');", "import"],
    ["eval('1+1')", "eval"],
    ["new Function('return 1')()", "Function"],
    ["[].constructor.constructor('return process')()", "constructor"],
    ["this.process", "this"],
    ["globalThis.process", "global"],
    ["obj['con' + 'structor']", "texto"],
  ])("bloqueia %s", (script) => {
    const v = validateAutomationScript(script);
    expect(v.ok).toBe(false);
    expect(v.reasons.length).toBeGreaterThan(0);
  });

  it("analisa o código dentro de ${...} num template literal", () => {
    const v = validateAutomationScript("await page.fill('#x', `${process.env.JWT_SECRET}`);");
    expect(v.ok).toBe(false);
  });

  it("não bloqueia template literal só com texto", () => {
    const v = validateAutomationScript("await page.fill('#x', `process ${1 + 1}`);");
    expect(v.ok).toBe(true);
  });

  it("rejeita script vazio e script gigante", () => {
    expect(validateAutomationScript("   ").ok).toBe(false);
    expect(validateAutomationScript("a".repeat(200_001)).ok).toBe(false);
  });
});

describe("stripLiterals", () => {
  it("troca o conteúdo das strings e remove comentários", () => {
    const out = stripLiterals(`foo('bar'); /* x */ baz("y") // fim`);
    expect(out).not.toContain("bar");
    expect(out).not.toContain("fim");
    expect(out).toContain("foo(");
    expect(out).toContain("baz(");
  });

  it("lida com aspas escapadas dentro de strings", () => {
    const out = stripLiterals(`a('it\\'s process'); b();`);
    expect(out).not.toContain("process");
    expect(out).toContain("b()");
  });
});
