jest.mock("../src/config/db", () => ({ prisma: {} }));
import { buildExport, normalizeOptions, FRAMEWORKS } from "../src/services/export";
import { seleniumBy, lowerRaw } from "../src/services/export/java";
import { sampleInput } from "./fixtures-export";

const names = (m: Map<string, string>) => [...m.keys()];
const allText = (m: Map<string, string>) => [...m.values()].join("\n");

describe("exportação Java (Playwright e Selenium)", () => {
  it("oferece Playwright Java e Selenium Java com os 3 estilos", () => {
    for (const id of ["playwright-java", "selenium-java"]) {
      const f = FRAMEWORKS.find((x) => x.id === id)!;
      expect(f.language).toMatch(/Java/);
      expect(f.styles).toEqual(["simple", "pom", "bdd"]);
      expect(normalizeOptions({ framework: id, style: "bdd" }).style).toBe("bdd");
    }
  });

  it("Playwright Java simples: Maven, JUnit 5, sem senha, dados gerados em Java", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "simple" });
    expect(names(r.files)).toEqual(
      expect.arrayContaining(["pom.xml", ".env.example", "README.md", ".gitignore", ".github/workflows/tests.yml", "src/test/java/qa/support/Env.java", "src/test/java/qa/support/Data.java", "src/test/java/qa/support/BaseTest.java", "src/test/java/qa/tests/CadastroTest.java", "src/test/java/qa/tests/SemSessaoTest.java"])
    );
    expect(r.files.get("pom.xml")).toContain("com.microsoft.playwright");
    expect(r.files.get("pom.xml")).toContain("junit-jupiter");
    expect(r.files.get("pom.xml")).not.toContain("cucumber");
    expect(r.files.get(".env.example")).toContain("PERFIL_ADMIN_USUARIO=a@b.c");
    expect(r.files.get("src/test/java/qa/tests/CadastroTest.java")).toContain("Data.cpf()");
    expect(r.files.get("src/test/java/qa/tests/CadastroTest.java")).toContain("class CadastroTest extends BaseTest");
    expect(r.files.get("src/test/java/qa/tests/SemSessaoTest.java")).toContain("protected boolean authenticated()");
    expect(r.files.get("src/test/java/qa/tests/SemSessaoTest.java")).toContain('Env.cred("admin", "password")');
    expect(r.files.get(".github/workflows/tests.yml")).toContain("mvn -B test");
    expect(r.files.get(".github/workflows/tests.yml")).not.toContain("npm run");
    expect(r.files.get("README.md")).toContain("mvn test");
  });

  it("trechos gerados pela plataforma (texto quebrado, login negado) viram Java de verdade", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "simple" });
    const t = allText(r.files);
    expect(t).toContain("Smells.find(page.innerText(\"body\"))");
    expect(t).toContain("assertTrue(denied)");
    expect(r.files.get("src/test/java/qa/support/Smells.java")).toContain("NaN");
    expect(t).not.toContain("__achados");
  });

  it("nomes de método legíveis e sem corte no meio da palavra", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "simple" });
    const methods = [...(r.files.get("src/test/java/qa/tests/CadastroTest.java") || "").matchAll(/void (\w+)\(\)/g)].map((m) => m[1]);
    expect(methods.length).toBeGreaterThan(3);
    expect(new Set(methods).size).toBe(methods.length);
    for (const m of methods) expect(m.length).toBeLessThanOrEqual(60);
  });

  it("Page Object (Playwright): locators em classes Page", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "pom" });
    expect(r.files.get("src/test/java/qa/pages/CadastroPage.java")).toContain("public class CadastroPage");
    expect(r.files.get("src/test/java/qa/pages/CadastroPage.java")).toContain("public Locator email()");
    expect(r.files.get("src/test/java/qa/tests/CadastroTest.java")).toContain("cadastroPage.email().fill(");
  });

  it("Selenium: Chrome com esperas explícitas e By no Page Object", async () => {
    const simple = await buildExport(sampleInput(), { framework: "selenium-java", style: "simple" });
    expect(simple.files.get("pom.xml")).toContain("selenium-java");
    expect(simple.files.get("src/test/java/qa/support/Ui.java")).toContain("WebDriverWait");
    expect(simple.files.get("src/test/java/qa/tests/CadastroTest.java")).toContain("Ui.fill(driver, By.cssSelector(");
    const pom = await buildExport(sampleInput(), { framework: "selenium-java", style: "pom" });
    expect(pom.files.get("src/test/java/qa/pages/CadastroPage.java")).toContain("public By email()");
    expect(pom.files.get("src/test/java/qa/tests/CadastroTest.java")).toContain("Ui.fill(driver, cadastroPage.email(),");
  });

  it("BDD com Cucumber: .feature, passos, hooks e execução pelo JUnit", async () => {
    for (const framework of ["playwright-java", "selenium-java"]) {
      const r = await buildExport(sampleInput(), { framework, style: "bdd", language: "pt" });
      expect(r.files.get("src/test/resources/features/cadastro.feature")).toContain("# language: pt");
      expect(r.files.get("src/test/resources/features/cadastro.feature")).toContain('Dado que acesso "/cadastro"');
      expect(r.files.get("src/test/resources/features/sem_sessao.feature")).toContain("@sem-login");
      expect(r.files.get("src/test/java/qa/steps/CommonSteps.java")).toContain('@Given("que acesso {string}")');
      expect(r.files.get("src/test/java/qa/steps/Locators.java")).toContain("ALL.put(\"cadastro\"");
      expect(r.files.get("src/test/java/qa/RunCucumberTest.java")).toContain('@IncludeEngines("cucumber")');
      expect(r.files.get("src/test/java/qa/RunCucumberTest.java")).toContain('FILTER_TAGS_PROPERTY_NAME, value = "not @skip"');
      expect(r.files.get("pom.xml")).toContain("cucumber-java");
      expect(names(r.files)).not.toContain("src/test/java/qa/support/BaseTest.java");
    }
  });

  it("BDD em inglês usa frases em inglês", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "bdd", language: "en" });
    expect(r.files.get("src/test/resources/features/cadastro.feature")).toContain('Given I open "/cadastro"');
    expect(r.files.get("src/test/java/qa/steps/CommonSteps.java")).toContain('@Given("I open {string}")');
  });

  it("Selenium: traduz seletores da plataforma e avisa o que não tem equivalente", () => {
    expect(seleniumBy('[name="email"]')).toBe('By.cssSelector("[name=\\"email\\"]")');
    expect(seleniumBy('text="Salvar"')).toContain("normalize-space(text())='Salvar'");
    expect(seleniumBy('role=button[name="Entrar"]')).toContain("self::button");
    expect(seleniumBy('role=button[name="Entrar"]')).toContain("'Entrar'");
    expect(seleniumBy("div:has-text('x') >> a")).toBeNull();
    expect(seleniumBy("role=slider")).toBeNull();
  });

  it("lowerRaw troca só o que reconhece e mantém o resto como raw", () => {
    const out = lowerRaw([
      { k: "raw", code: "const __t = await page.evaluate(() => document.body ? document.body.innerText : '');" },
      { k: "raw", code: "const __achados = [];" },
      { k: "raw", code: 'if (/\\bNaN\\b/.test(__t)) __achados.push("x");' },
      { k: "shot", label: "a" },
      { k: "raw", code: "expect(__achados.join(' | ')).toBe('');" },
      { k: "raw", code: "alguma coisa que ninguém conhece();" },
    ]);
    expect(out.map((s) => (s.k === "raw" ? s.code : s.k))).toEqual(["@@smell-scan", "shot", "@@smell-assert", "alguma coisa que ninguém conhece();"]);
  });

  it("extras desligados e dados fixos valem para Java", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", testData: "fixed", extras: { readme: false, ci: false, report: false, evidence: false } });
    expect(names(r.files)).not.toContain("README.md");
    expect(names(r.files)).not.toContain(".github/workflows/tests.yml");
    expect(r.files.get("src/test/java/qa/support/BaseTest.java")).not.toContain("setRecordVideoDir");
    expect(r.files.get("src/test/java/qa/tests/CadastroTest.java")).not.toContain("Data.cpf()");
    expect(r.files.get("src/test/java/qa/tests/CadastroTest.java")).toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
  });
});

describe("exportação Java com TestNG", () => {
  it("usa TestNG: anotações, ordem de assertEquals e Cucumber-TestNG", async () => {
    const simple = await buildExport(sampleInput(), { framework: "selenium-java", style: "simple", runner: "testng" });
    const t = simple.files.get("src/test/java/qa/tests/CadastroTest.java")!;
    expect(t).toContain("import org.testng.annotations.Test;");
    expect(t).toContain("import static org.testng.Assert.*;");
    expect(t).toContain("public class CadastroTest extends BaseTest");
    expect(t).toMatch(/@Test\(description = ".+"\)/);
    expect(t).toContain('assertEquals(String.join(" | ", Ui.errors(driver)), "");');
    expect(t).toContain("@Test(enabled = false, description");
    expect(simple.files.get("pom.xml")).toContain("<artifactId>testng</artifactId>");
    expect(simple.files.get("pom.xml")).not.toContain("junit-jupiter");
    expect(names(simple.files)).not.toContain("src/test/java/qa/support/Outcome.java");
    expect(simple.files.get("src/test/java/qa/support/BaseTest.java")).toContain("@AfterMethod(alwaysRun = true)");

    const bdd = await buildExport(sampleInput(), { framework: "playwright-java", style: "bdd", runner: "testng" });
    expect(bdd.files.get("src/test/java/qa/RunCucumberTest.java")).toContain("extends AbstractTestNGCucumberTests");
    expect(bdd.files.get("pom.xml")).toContain("cucumber-testng");
    expect(bdd.files.get("pom.xml")).not.toContain("cucumber-junit-platform-engine");
  });

  it("nomes de método terminam em palavra inteira", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "simple" });
    const t = r.files.get("src/test/java/qa/tests/CadastroTest.java")!;
    expect(t).toMatch(/void paginaCadastroSemProblemasGravesDeAcessibilidade\(\)/);
  });
});

describe("BDD Java: frases próprias para os testes da plataforma", () => {
  it("texto quebrado e login negado viram passos, sem TODO", async () => {
    const r = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", language: "pt" });
    const home = r.files.get("src/test/resources/features/home.feature")!;
    expect(home).toContain("Então não há textos quebrados na tela");
    expect(home).not.toContain("@skip");
    expect(r.files.get("src/test/resources/features/sem_sessao.feature")).toContain('o acesso é negado em "/login" pelo campo "p"');
    const steps = r.files.get("src/test/java/qa/steps/CommonSteps.java")!;
    expect(steps).toContain('@Then("não há textos quebrados na tela")');
    expect(steps).toContain('@Then("o acesso é negado em {string} pelo campo {string}")');
    expect(steps).not.toMatch(/@\w+\("[^"]*[()][^"]*"\)/); // parênteses viram texto opcional no Cucumber
  });
});
