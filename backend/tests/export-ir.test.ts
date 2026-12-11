import { parseScript, elementName } from "../src/services/export/ir";

describe("receita neutra (IR)", () => {
  it("lê scripts gerados pelo Autopilot sem sobrar passo desconhecido", () => {
    const r = parseScript(
      [
        "const __erros = [];",
        "page.on('pageerror', (e) => { __erros.push('Erro JS: ' + e.message); });",
        "page.on('response', (r) => { if (r.status() >= 500) { __erros.push('HTTP ' + r.status() + ' em ' + r.url()); } });",
        "const __resp = await page.goto(BASE_URL + \"/cadastro\", { waitUntil: 'domcontentloaded' });",
        "await page.locator(\"[name=\\\"email\\\"]\").first().fill(\"{{email_unico}}\");",
        "await stepShot('Preenchido');",
        "expect(__resp && __resp.status() < 400).toBeTruthy();",
        "expect(__erros.join(' | ')).toBe('');",
      ].join("\n")
    );
    expect(r.rawCount).toBe(0);
    expect(r.steps.map((s) => s.k)).toEqual(["watchErrors", "goto", "fill", "shot", "expectStatusOk", "expectNoErrors"]);
    const fill: any = r.steps[2];
    expect(fill.el.selector).toBe('[name="email"]');
    expect(fill.el.name).toBe("email");
    expect(fill.value).toBe("{{email_unico}}");
  });

  it("entende o teste de página com mensagem clara de status", () => {
    const r = parseScript(
      "expect(__resp && __resp.status() < 400 ? '' : 'A página respondeu HTTP ' + (__resp ? __resp.status() : 'sem resposta') + ' (esperado: abaixo de 400)').toBe('');"
    );
    expect(r.rawCount).toBe(0);
    expect(r.steps[0].k).toBe("expectStatusOk");
  });

  it("lê gravações (page.click/fill/…) e detecta abas", () => {
    const r = parseScript(
      [
        'await page.goto(BASE_URL + "/x");',
        'await page.click("role=button[name=\\"Salvar\\"]");',
        'await page.selectOption("#uf", "SP");',
        'await page.uncheck("#a");',
        "await page.waitForTimeout(500); // ritmo da gravação",
        "const __aba1 = page;",
        "const [__novaAba1] = await Promise.all([page.context().waitForEvent('page'), page.click(\"text=\\\"Ajuda\\\"\")]);",
        "page = __novaAba1;",
      ].join("\n")
    );
    expect(r.multiTab).toBe(true);
    expect(r.steps.slice(0, 5).map((s) => s.k)).toEqual(["goto", "click", "select", "check", "wait"]);
    expect(r.rawCount).toBe(3); // linhas de troca de aba ficam como "raw"
  });

  it("o que não entende vira raw (nada some em silêncio)", () => {
    const r = parseScript("await page.hover('#menu');");
    expect(r.rawCount).toBe(1);
    expect(r.steps[0]).toEqual({ k: "raw", code: "await page.hover('#menu');" });
  });

  it("nomes legíveis de elementos", () => {
    expect(elementName('role=button[name="Salvar"]')).toBe("Salvar");
    expect(elementName('[data-testid="login-btn"]')).toBe("login-btn");
    expect(elementName("#email")).toBe("email");
    expect(elementName('text="Ajuda"')).toBe("Ajuda");
  });
});
