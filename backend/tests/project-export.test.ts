jest.mock("../src/config/db", () => ({ prisma: {} }));
import { buildExport, normalizeOptions } from "../src/services/export";
import { sampleInput } from "./fixtures-export";
import { parseScript } from "../src/services/export/ir";
import { cyUnsupported } from "../src/services/export/cypress";
import { smellScript } from "../src/services/screen-smells";
import { tableTestScript } from "../src/services/table-probe";

const names = (m: Map<string, string>) => [...m.keys()];
const allText = (m: Map<string, string>) => [...m.values()].join("\n");

describe("exportação multi-ferramenta", () => {
  it("normaliza opções inválidas para padrões seguros", () => {
    const o = normalizeOptions({ framework: "selenium", style: "bdd", envPrefix: "qa app!", language: "xx", extras: { ci: false } });
    expect(o.framework).toBe("playwright");
    expect(o.language).toBe("pt");
    expect(o.envPrefix).toBe("QA_APP");
    expect(o.extras.ci).toBe(false);
    expect(o.extras.readme).toBe(true);
    // Python não tem BDD → volta para simples
    expect(normalizeOptions({ framework: "playwright-python", style: "bdd" }).style).toBe("simple");
  });

  it("Playwright simples: estrutura, variáveis e nunca inclui senha", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright", style: "simple", clientReady: false });
    expect(names(r.files)).toEqual(
      expect.arrayContaining(["package.json", "playwright.config.ts", ".env.example", "README.md", "src/config/env.ts", "tests/auth.setup.ts", "tests/sem-sessao/sem_sessao.spec.ts", "tests/cadastro/cadastro.spec.ts", ".github/workflows/tests.yml", "eslint.config.mjs", ".prettierrc.json"])
    );
    expect(r.files.get(".env.example")).toContain("PERFIL_ADMIN_USUARIO=a@b.c");
    expect(r.files.get(".env.example")).toMatch(/PERFIL_ADMIN_SENHA=\n/);
    expect(r.files.get("tests/sem-sessao/sem_sessao.spec.ts")).toContain("cred('admin', 'password')");
    expect(r.files.get("tests/cadastro/cadastro.spec.ts")).toContain("data.cpf()");
    expect(r.files.get("tests/cadastro/cadastro.spec.ts")).toContain("FALHOU");
    expect(r.files.get("README.md")).toContain("npm run test:ui");
  });

  it("variáveis de ambiente: prefixo e estilo escolhidos", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright", envPrefix: "qa", envStyle: "en", language: "en" });
    expect(r.files.get(".env.example")).toContain("QA_ADMIN_USERNAME=a@b.c");
    expect(r.files.get(".env.example")).toContain("QA_ADMIN_PASSWORD=");
    expect(r.files.get(".env.example")).toContain("QA_DEFAULT=admin");
    expect(allText(r.files)).not.toContain("PERFIL_");
    expect(r.files.get("README.md")).toContain("automated tests");
  });

  it("dados fixos: grava valores no lugar de geradores", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright", testData: "fixed" });
    const spec = r.files.get("tests/cadastro/cadastro.spec.ts")!;
    expect(spec).not.toContain("data.cpf()");
    expect(spec).toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
  });

  it("includeFailed=false remove testes que falharam", async () => {
    const withFailed = await buildExport(sampleInput(), { includeFailed: true });
    const without = await buildExport(sampleInput(), { includeFailed: false });
    expect(without.total).toBe(withFailed.total - 1);
    expect(allText(without.files)).not.toContain("elemento não encontrado");
  });

  it("extras desligados não geram README/CI/resultado", async () => {
    const r = await buildExport(sampleInput(), { extras: { readme: false, ci: false, report: false, evidence: false } });
    expect(names(r.files)).not.toContain("README.md");
    expect(names(r.files)).not.toContain(".github/workflows/tests.yml");
    expect(names(r.files)).not.toContain("PLATFORM-RESULT.md");
    expect(r.files.get("playwright.config.ts")).toContain("retain-on-failure");
  });

  it("Page Object Model: locators nas páginas, testes só descrevem o fluxo", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright", style: "pom" });
    expect(r.files.get("src/pages/cadastro.page.ts")).toContain("class CadastroPage");
    expect(r.files.get("tests/cadastro/cadastro.spec.ts")).toContain("cadastroPage.email.fill(");
    expect(r.files.get("tests/cadastro/cadastro.spec.ts")).not.toContain("page.locator('[name=\"cpf\"]')");
  });

  it("BDD (PT e EN): .feature, passos reutilizáveis e seletores nomeados", async () => {
    const pt = await buildExport(sampleInput(), { framework: "playwright", style: "bdd", language: "pt" });
    expect(pt.files.get("features/cadastro.feature")).toContain("# language: pt");
    expect(pt.files.get("features/cadastro.feature")).toContain('Dado que acesso "/cadastro"');
    expect(pt.files.get("features/cadastro.feature")).toContain('preencho "cpf" com "${cpf}"');
    expect(pt.files.get("src/locators/cadastro.ts")).toContain(`cpf: '[name="cpf"]'`);
    const en = await buildExport(sampleInput(), { framework: "playwright", style: "bdd", language: "en" });
    expect(en.files.get("features/cadastro.feature")).toContain('Given I open "/cadastro"');
    // gravação com troca de aba vira @skip com aviso
    expect(en.files.get("features/cadastro.feature")).toMatch(/@skip\n\s+Scenario: Fluxo gravado/);
    expect(en.warnings.join(" ")).toContain("Fluxo gravado");
  });

  it("Cypress: testes que usam recursos sem equivalente ficam it.skip com aviso", async () => {
    const r = await buildExport(sampleInput(), { framework: "cypress", style: "simple" });
    const spec = r.files.get("cypress/e2e/cadastro/cadastro.cy.ts")!;
    expect(spec).toContain("it.skip(");
    expect(spec).toContain("cy.visit(");
    expect(r.files.get("cypress.config.ts")).toContain("PERFIL_ADMIN_SENHA");
    expect(r.files.get("cypress.config.ts")).not.toMatch(/PERFIL_ADMIN_SENHA=\w/);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("Cypress BDD usa o preprocessador de Cucumber", async () => {
    const r = await buildExport(sampleInput(), { framework: "cypress", style: "bdd" });
    expect(names(r.files)).toEqual(expect.arrayContaining(["cypress/e2e/cadastro.feature", "cypress/support/step_definitions/common.steps.ts", "cypress/support/locators-map/index.ts"]));
    expect(r.files.get("package.json")).toContain("cypress-cucumber-preprocessor");
  });

  it("Playwright Python: pytest, conftest e POM", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-python", style: "pom" });
    expect(names(r.files)).toEqual(expect.arrayContaining(["conftest.py", "pytest.ini", "requirements.txt", "support/env.py", "pages/cadastro_page.py", "tests/cadastro/test_cadastro.py"]));
    expect(r.files.get("tests/cadastro/test_cadastro.py")).toContain("cadastro_page.email.fill(");
    expect(r.files.get("tests/cadastro/test_cadastro.py")).toContain("@pytest.mark.skip");
  });

  it("nenhum formato carrega senha", async () => {
    for (const framework of ["playwright", "cypress", "playwright-python"] as const) {
      const r = await buildExport(sampleInput(), { framework });
      expect(allText(r.files)).not.toMatch(/SENHA=[^\s]/);
    }
  });

  it("acessibilidade e performance saem em cada ferramenta", async () => {
    const pw = await buildExport(sampleInput(), { framework: "playwright" });
    expect(pw.files.get("tests/cadastro/cadastro.spec.ts")).toContain("new AxeBuilder({ page })");
    expect(pw.files.get("tests/cadastro/cadastro.spec.ts")).toContain("toBeLessThanOrEqual(4000)");
    expect(pw.files.get("package.json")).toContain("@axe-core/playwright");
    const cy = await buildExport(sampleInput(), { framework: "cypress" });
    expect(cy.files.get("cypress/e2e/cadastro/cadastro.cy.ts")).toContain("cy.checkA11y(");
    expect(cy.files.get("cypress/support/e2e.ts")).toContain("cypress-axe");
    const py = await buildExport(sampleInput(), { framework: "playwright-python" });
    expect(py.files.get("tests/cadastro/test_cadastro.py")).toContain("Axe().run(page)");
    expect(py.files.get("requirements.txt")).toContain("axe-playwright-python");
    const bdd = await buildExport(sampleInput(), { framework: "playwright", style: "bdd", language: "en" });
    expect(bdd.files.get("features/cadastro.feature")).toContain("there are no serious accessibility problems");
    expect(bdd.files.get("features/cadastro.feature")).toContain("the page loads within 4000 milliseconds");
  });
});

describe("exportação em JavaScript", () => {
  const parseOk = (code: string) => {
    const ts = require("typescript");
    const r = ts.transpileModule(code, { reportDiagnostics: true, compilerOptions: { allowJs: true, module: ts.ModuleKind.ESNext } });
    return r.diagnostics.length === 0;
  };
  for (const framework of ["playwright", "cypress"]) {
    for (const style of ["simple", "pom", "bdd"]) {
      it(`${framework} ${style}: sem arquivos .ts, módulos ES e sem TypeScript no package.json`, async () => {
        const r = await buildExport(sampleInput(), { framework, style, scriptLang: "js" });
        const n = names(r.files);
        expect(n.filter((p) => p.endsWith(".ts"))).toEqual([]);
        expect(n).not.toContain("tsconfig.json");
        const pkg = JSON.parse(r.files.get("package.json")!);
        expect(pkg.type).toBe("module");
        expect(JSON.stringify(pkg)).not.toMatch(/typescript|ts-node|@types\//);
        expect(pkg.scripts.typecheck).toBeUndefined();
        for (const [p, c] of r.files) if (p.endsWith(".js")) expect(parseOk(c)).toBe(true);
        expect(allText(r.files)).not.toMatch(/\bas const\b|: string\b|interface \w+ \{/);
        expect(allText(r.files)).not.toContain("typescript-eslint");
      });
    }
  }
  it("mantém TypeScript por padrão e ignora js nas outras ferramentas", async () => {
    const a = await buildExport(sampleInput(), { framework: "playwright" });
    expect(names(a.files)).toContain("playwright.config.ts");
    expect(normalizeOptions({ framework: "playwright-python", scriptLang: "js" }).scriptLang).toBe("ts");
  });
  it("imports relativos levam extensão .js", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright", style: "simple", scriptLang: "js" });
    const spec = [...r.files.entries()].find(([p]) => p.endsWith("cadastro.spec.js"))![1];
    expect(spec).toMatch(/from '\.\.\/\.\.\/src\/[^']+\.js'/);
  });
});

describe("exportação: responsividade (celular/tablet)", () => {
  const withResp = () => {
    const input: any = sampleInput();
    const first = input.cases[0];
    first.script = [
      "const __resp = await page.goto(BASE_URL + '/', { waitUntil: 'domcontentloaded' });",
      "const __resp1 = await auditResponsive(375, 667);",
      "await stepShot('Celular (375×667)');",
      "const __resp2 = await auditResponsive(768, 1024);",
      "await stepShot('Tablet (768×1024)');",
      "expect([...__resp1, ...__resp2].join(' | ')).toBe('');",
    ].join("\n");
    return input;
  };
  it("Playwright TS: helper e chamadas por tamanho", async () => {
    const r = await buildExport(withResp(), { framework: "playwright", style: "simple" });
    const text = allText(r.files);
    expect(r.files.has("src/helpers/responsive.ts")).toBe(true);
    expect(text).toContain("await checkResponsive(page, 375, 667)");
    expect(text).toContain("await checkResponsive(page, 768, 1024)");
    expect(text).toContain("expect([...resp1, ...resp2].join(' | ')).toBe('');");
    expect(text).not.toContain("auditResponsive");
  });
  it("Cypress e Python trazem o helper", async () => {
    const cy = await buildExport(withResp(), { framework: "cypress", style: "simple" });
    expect(cy.files.has("cypress/support/responsive.ts")).toBe(true);
    expect(allText(cy.files)).toContain("checkResponsive(375, 667)");
    const py = await buildExport(withResp(), { framework: "playwright-python", style: "simple" });
    expect(py.files.has("support/responsive.py")).toBe(true);
    expect(allText(py.files)).toContain("check_responsive(page, 375, 667)");
  });
  it("BDD e Java não geram verde falso: o caso fica pendente com aviso", async () => {
    for (const o of [{ framework: "playwright", style: "bdd" }, { framework: "cypress", style: "bdd" }, { framework: "playwright-java", style: "simple" }]) {
      const r = await buildExport(withResp(), o);
      expect(allText(r.files)).not.toContain("auditResponsive");
      expect(r.files.has("src/helpers/responsive.ts")).toBe(false);
    }
  });
});

describe("exportação Cypress: passos do robô viram código de verdade", () => {
  const byLabelLine = `await page.getByLabel("Nome").or(page.locator("xpath=//label[contains(normalize-space(.), \\"Nome\\")]/following::*[self::input or self::textarea or self::select][1]")).first().fill("{{qa_tag}} um valor");`;
  const textBlock = [
    `{ let __ok = await page.getByText(new RegExp("Salvo com sucesso", 'i')).first().isVisible().catch(() => false);`,
    `if (!__ok) { await page.waitForTimeout(3000); __ok = await page.getByText(new RegExp("Salvo com sucesso", 'i')).first().isVisible().catch(() => false); }`,
    `if (!__ok) { const __seen = await page.evaluate(() => 1).catch(() => ''); expect(__ok, "Resultado esperado não ocorreu: Salvo" + ' — Na tela apareciam estes títulos/janelas: ' + (__seen || '(nenhum)')).toBe(true); }`,
    `else expect(__ok).toBe(true); }`,
  ];
  const script = [
    "const __erros = [];",
    "page.on('pageerror', (e) => __erros.push('JS error: ' + e.message));",
    "page.on('response', (r) => { if (r.status() >= 500) __erros.push('HTTP'); });",
    "await page.goto(BASE_URL + '/x', { waitUntil: 'domcontentloaded' });",
    byLabelLine,
    "await expect(page.locator('[role=dialog], dialog, .modal, [class*=modal i]').first(), 'A janela (modal) esperada não abriu').toBeVisible();",
    "await page.getByRole('button', { name: /^(confirmar|sim|ok|excluir|apagar|remover|anular|enviar)/i }).last().click();",
    ...textBlock,
    `expect(page.url(), "Resultado esperado não ocorreu").toMatch(/\\/inicio/);`,
    `expect(__erros.join(' | '), "Houve erro na tela").toBe('');`,
    `expect(await page.title()).toContain('');`,
    `const __negado = (await page.locator("[name=\\"p\\"]").first().isVisible()) || page.url().includes("/login") || (await page.locator('[role="alert"], .error').count()) > 0;`,
    "expect(__negado).toBe(true);",
    smellScript("/x"),
    tableTestScript("/y"),
  ].join("\n");

  it("nenhuma linha fica sem equivalente em Cypress", () => {
    const r = parseScript(script);
    expect(r.steps.map(cyUnsupported).filter(Boolean)).toEqual([]);
  });

  it("texto esperado leva a mensagem original; campo pelo rótulo vira byLabel; modo cliente limpo", async () => {
    const input: any = {
      projectName: "P", baseUrl: "https://a.test/", loginUrl: "https://a.test/login", profiles: [{ profile: "admin", username: "a@b.c" }],
      cases: [{ title: "Fluxo", module: "Cadastro", script, tags: [], lastStatus: "FAILED", lastError: "x" }],
      report: { createdAt: new Date().toISOString(), totalTests: 1, passed: 0, failed: 1, regressions: 0 },
    };
    const r = await buildExport(input, { framework: "cypress", style: "simple" });
    const spec = r.files.get("cypress/e2e/cadastro/cadastro.cy.ts")!;
    expect(spec).not.toContain("it.skip");
    expect(spec).not.toContain("TODO (no Cypress");
    expect(spec).toContain("byLabel('Nome')");
    expect(spec).toContain("expectModalOpen(");
    expect(spec).toContain("clickConfirm();");
    expect(spec).toContain("expectTextVisible('Salvo com sucesso', 'Resultado esperado não ocorreu: Salvo')");
    expect(spec).toContain("expectTableOk();");
    expect(spec).toContain("includes('/login')");
    expect(spec).toContain("found.push(");
    expect(spec).toContain("from '../../support/robot'");
    expect(r.files.get("cypress/support/robot.ts")).toContain("export function byLabel");
    expect(spec).not.toContain("FALHOU");
    expect(r.files.has("PLATFORM-RESULT.md")).toBe(false);
    expect(r.files.get("README.md")).not.toContain("falharam");
    const r2 = await buildExport(input, { framework: "cypress", style: "simple", clientReady: false });
    expect(r2.files.get("cypress/e2e/cadastro/cadastro.cy.ts")).toContain("FALHOU");
    expect(r2.files.has("PLATFORM-RESULT.md")).toBe(true);
  });
});

describe("exportação Cypress: outros ambientes sem editar os testes", () => {
  it("gera .env por ambiente, scripts, mapa de telas/textos e README", async () => {
    const r = await buildExport(sampleInput(), { framework: "cypress", style: "simple" });
    const cfg = r.files.get("cypress.config.ts")!;
    expect(cfg).toContain("function ambiente(");
    expect(cfg).toContain("before:run");
    expect(cfg).toContain("return ambiente(on, config)");
    expect(r.files.get("package.json")).toContain('"test:homolog": "cypress run --env ambiente=homolog"');
    expect(r.files.get("package.json")).toContain('"test:producao"');
    expect(r.files.get(".env.homolog.example")).toContain("BASE_URL=");
    expect(r.files.get(".env.homolog.example")).toMatch(/PERFIL_ADMIN_SENHA=\n/);
    expect(r.files.get(".gitignore")).toContain("!.env.*.example");
    expect(r.files.get("cypress/support/mapa.ts")).toContain("export const tela");
    const spec = r.files.get("cypress/e2e/cadastro/cadastro.cy.ts")!;
    expect(spec).toContain("cy.visit(tela(");
    expect(spec).toContain("from '../../support/mapa'");
    expect(r.files.get("README.md")).toContain("test:homolog");
    // nenhuma senha vai nos arquivos de exemplo
    expect(r.files.get(".env.producao.example")).not.toMatch(/SENHA=\S/);
  });

  it("POM, BDD e JavaScript continuam gerando e usam o mapa", async () => {
    const pom = await buildExport(sampleInput(), { framework: "cypress", style: "pom" });
    expect(pom.files.get("cypress/pages/cadastro.page.ts")).toContain("tela(path)");
    const bdd = await buildExport(sampleInput(), { framework: "cypress", style: "bdd" });
    expect(bdd.files.get("cypress.config.ts")).toContain("return ambiente(on, config)");
    expect(bdd.files.get("cypress.config.ts")).toContain("addCucumberPreprocessorPlugin");
    const js = await buildExport(sampleInput(), { framework: "cypress", style: "simple", scriptLang: "js" });
    expect(js.files.has("cypress/support/mapa.js")).toBe(true);
    expect(js.files.get("cypress.config.js")).toContain("function ambiente(");
  });

  it("em inglês, as mensagens também saem em inglês", async () => {
    const r = await buildExport(sampleInput(), { framework: "cypress", language: "en" });
    expect(r.files.get("cypress.config.ts")).toContain("Could not open ");
  });
});
