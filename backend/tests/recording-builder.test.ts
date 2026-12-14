import {
  buildTestCaseFromActions,
  cleanActions,
  js,
  urlToRegexLiteral,
} from "../src/services/recording-builder.service";
import { validateAutomationScript } from "../src/services/script-safety.service";
import type { RecordedAction } from "../src/services/recorder.service";

const BASE = "https://qa.exemplo.com";

// Garante que o script gerado é JavaScript válido (só compila, não executa).
function assertSyntaxOk(script: string) {
  const blocked = ["process", "require", "module", "exports", "global", "globalThis", "Buffer"];
  // eslint-disable-next-line no-new-func
  expect(() => new Function("page", "expect", "BASE_URL", "stepShot", ...blocked, `"use strict"; return (async () => { ${script}\n })();`)).not.toThrow();
}

describe("js()", () => {
  it("gera literais válidos com aspas, barras e quebras de linha", () => {
    for (const value of [`it's`, `"dupla"`, "linha1\nlinha2", "C:\\pasta", "`crase`", "\u2028"]) {
      // eslint-disable-next-line no-eval
      expect(new Function(`return ${js(value)}`)()).toBe(value);
    }
  });
});

describe("buildTestCaseFromActions", () => {
  const actions: RecordedAction[] = [
    { type: "goto", url: `${BASE}/login` },
    { type: "fill", selector: '[data-testid="email"]', label: "E-mail", value: "qa@teste.com" },
    { type: "fill", selector: '[data-testid="senha"]', label: "Senha", value: "S3nh@Teste", secret: true },
    { type: "click", selector: 'role=button[name="Entrar"]', label: "Entrar" },
    { type: "navigated", url: `${BASE}/dashboard` },
  ];

  it("gera passos em português, sem mostrar senha", () => {
    const { steps } = buildTestCaseFromActions(actions, BASE, "Dashboard", `${BASE}/dashboard`);
    const text = steps.map((s) => s.action).join("\n");
    expect(steps).toHaveLength(5);
    expect(text).toContain('Preencher "E-mail" com "qa@teste.com"');
    expect(text).toContain("••••••••");
    expect(text).not.toContain("S3nh@Teste");
  });

  it("usa BASE_URL, espera a navegação e verifica o destino final", () => {
    const { automationScript } = buildTestCaseFromActions(actions, BASE, "Dashboard", `${BASE}/dashboard`);
    expect(automationScript).toContain('await page.goto(BASE_URL + "/login");');
    expect(automationScript).toContain("await page.waitForURL(/^https?:");
    expect(automationScript).toContain("expect(page.url()).toMatch(/^https?:");
    expect(automationScript).toContain('expect(await page.title()).toBe("Dashboard");');
    assertSyntaxOk(automationScript);
    expect(validateAutomationScript(automationScript).ok).toBe(true);
  });

  it("gera selectOption, press e uncheck", () => {
    const { automationScript } = buildTestCaseFromActions(
      [
        { type: "goto", url: BASE },
        { type: "select", selector: "select[name=\"pais\"]", value: "BR", optionLabel: "Brasil", label: "País" },
        { type: "check", selector: "[name=\"termos\"]", value: "false", label: "Termos" },
        { type: "press", selector: "[name=\"busca\"]", value: "Enter", label: "Busca" },
      ],
      BASE
    );
    expect(automationScript).toContain('await page.selectOption("select[name=\\"pais\\"]", "BR");');
    expect(automationScript).toContain('await page.uncheck("[name=\\"termos\\"]");');
    expect(automationScript).toContain('await page.press("[name=\\"busca\\"]", "Enter");');
    assertSyntaxOk(automationScript);
  });

  it("não quebra com texto multilinha, aspas e barras", () => {
    const { automationScript } = buildTestCaseFromActions(
      [
        { type: "goto", url: BASE },
        { type: "fill", selector: "textarea", label: "Obs", value: "linha 1\nlinha 'dois'\n\"três\" \\ fim" },
      ],
      BASE
    );
    assertSyntaxOk(automationScript);
  });

  it("avisa sobre seletores frágeis", () => {
    const { steps, automationScript, warnings } = buildTestCaseFromActions(
      [
        { type: "goto", url: BASE },
        { type: "click", selector: 'text="Salvar"', label: "Salvar", fragile: true },
      ],
      BASE,
      "Página"
    );
    expect(steps[1].action).toContain("[Revisar seletor]");
    expect(automationScript).toContain("Seletor frágil");
    expect(warnings.join(" ")).toContain("frágil");
    assertSyntaxOk(automationScript);
  });

  it("um script que termina em comentário continua válido", () => {
    const { automationScript } = buildTestCaseFromActions([{ type: "goto", url: BASE }], BASE);
    expect(automationScript.trim().split("\n").pop()).toMatch(/^\/\//);
    assertSyntaxOk(automationScript);
  });

  it("gravação vazia gera um script que FALHA de propósito", () => {
    const { automationScript, steps } = buildTestCaseFromActions([], BASE);
    expect(steps[0].action).toContain("Gravação vazia");
    expect(automationScript).toContain("expect(true).toBe(false)");
  });
});

describe("cleanActions", () => {
  it("junta redirecionamentos seguidos e mantém só a última navegação", () => {
    const out = cleanActions([
      { type: "goto", url: "https://x.com/" },
      { type: "navigated", url: "https://x.com/a" },
      { type: "navigated", url: "https://x.com/login" },
    ]);
    expect(out.map((a) => a.type)).toEqual(["goto", "navigated"]);
    expect(out[1].url).toBe("https://x.com/login");
  });

  it("mantém só o último preenchimento seguido do mesmo campo", () => {
    const out = cleanActions([
      { type: "fill", selector: "#a", value: "1" },
      { type: "fill", selector: "#a", value: "12" },
      { type: "fill", selector: "#b", value: "x" },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].value).toBe("12");
  });

  it("remove ações idênticas consecutivas", () => {
    const click: RecordedAction = { type: "click", selector: "#ok" };
    expect(cleanActions([click, { ...click }])).toHaveLength(1);
  });
});

describe("urlToRegexLiteral", () => {
  const toRegex = (url: string) => {
    const literal = urlToRegexLiteral(url)!;
    return new Function(`return ${literal}`)() as RegExp;
  };

  it("troca ids numéricos e UUIDs por 'qualquer coisa'", () => {
    const re = toRegex("https://qa.exemplo.com/bugs/123/editar");
    expect(re.test("https://qa.exemplo.com/bugs/999/editar")).toBe(true);
    expect(re.test("https://qa.exemplo.com/bugs/editar")).toBe(false);
    expect(re.test("https://qa.exemplo.com/bugs/999/excluir")).toBe(false);
    const uuid = toRegex("https://qa.exemplo.com/p/3fa85f64-5717-4562-b3fc-2c963f66afa6");
    expect(uuid.test("https://qa.exemplo.com/p/11111111-2222-3333-4444-555555555555")).toBe(true);
  });

  it("aceita query string e não casa com outro caminho", () => {
    const re = toRegex("https://qa.exemplo.com/dashboard");
    expect(re.test("https://qa.exemplo.com/dashboard?tab=1")).toBe(true);
    expect(re.test("https://qa.exemplo.com/dashboard/outro")).toBe(false);
    expect(re.test("https://qa.exemplo.com/login")).toBe(false);
  });

  it("suporta rotas com hash (#/pagina)", () => {
    const re = toRegex("https://qa.exemplo.com/app#/bugs/5");
    expect(re.test("https://qa.exemplo.com/app#/bugs/77")).toBe(true);
    expect(re.test("https://qa.exemplo.com/app#/users")).toBe(false);
  });

  it("devolve null para URL inválida", () => {
    expect(urlToRegexLiteral("não é url")).toBeNull();
  });
});
