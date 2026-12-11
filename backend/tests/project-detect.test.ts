jest.mock("../src/config/db", () => ({ prisma: {} }));
import JSZip from "jszip";
import { detectProject, detectFromZip, readZipText } from "../src/services/project-detect.service";
import { buildExport } from "../src/services/export";
import { sampleInput } from "./fixtures-export";
import { clientSeleniumTestng, clientPlaywrightJunit, clientCypress, clientPytest } from "./fixtures-client";

const names = (m: Map<string, string>) => [...m.keys()];

describe("leitura do projeto do cliente", () => {
  it("Maven + Selenium + TestNG + Cucumber em português", () => {
    const fit = detectProject(clientSeleniumTestng());
    expect(fit.language).toBe("java");
    expect(fit.build).toBe("maven");
    expect(fit.tool).toBe("selenium");
    expect(fit.runner).toBe("testng");
    expect(fit.bdd).toBe("cucumber");
    expect(fit.gherkinLanguage).toBe("pt");
    expect(fit.style).toBe("bdd");
    expect(fit.basePackage).toBe("com.acme.qa");
    expect(fit.pagesPackage).toBe("com.acme.qa.pages");
    expect(fit.stepsPackage).toBe("com.acme.qa.steps");
    expect(fit.testsPackage).toBe("com.acme.qa.tests");
    expect(fit.featuresDir).toBe("src/test/resources/features");
    expect(fit.recommended).toEqual({ framework: "selenium-java", style: "bdd", runner: "testng", language: "pt" });
    expect(fit.counts).toEqual({ tests: 1, pages: 2, steps: 1, features: 1 });
    expect(fit.summary).toContain("Selenium");
    expect(fit.summary).toContain("TestNG");
    // Selenium 3 vira aviso
    expect(fit.warnings.join(" ")).toContain("Selenium 3");
    expect(fit.placement).toBe(true);
  });

  it("Playwright + JUnit 5 com sufixos IT e PO", () => {
    const fit = detectProject(clientPlaywrightJunit());
    expect(fit.tool).toBe("playwright");
    expect(fit.runner).toBe("junit5");
    expect(fit.testSuffix).toBe("IT");
    expect(fit.pageSuffix).toBe("PO");
    expect(fit.style).toBe("pom");
    expect(fit.basePackage).toBe("br.com.loja");
    expect(fit.recommended.framework).toBe("playwright-java");
    expect(fit.recommended.runner).toBe("junit5");
  });

  it("Cypress com Cucumber e Python com pytest: recomenda a ferramenta certa, sem encaixe de pastas", () => {
    const cy = detectProject(clientCypress());
    expect(cy.recommended.framework).toBe("cypress");
    expect(cy.style).toBe("bdd");
    expect(cy.placement).toBe(false);
    const py = detectProject(clientPytest());
    expect(py.language).toBe("python");
    expect(py.recommended).toMatchObject({ framework: "playwright-python", style: "pom" });
    expect(py.counts.tests).toBe(2);
  });

  it("lê um zip de verdade (ignora node_modules/target e remove a pasta raiz)", async () => {
    const zip = new JSZip();
    for (const [p, c] of clientPlaywrightJunit()) zip.file(`meu-projeto/${p}`, c);
    zip.file("meu-projeto/target/classes/Lixo.java", "package x; class Lixo {}");
    zip.file("meu-projeto/node_modules/a/b.js", "x");
    const buf = await zip.generateAsync({ type: "nodebuffer" });
    const files = await readZipText(buf);
    expect(names(files)).toContain("pom.xml");
    expect(names(files).some((p) => p.includes("target/") || p.includes("node_modules"))).toBe(false);
    expect((await detectFromZip(buf)).tool).toBe("playwright");
  });

  it("recusa arquivo que não é projeto", async () => {
    const zip = new JSZip();
    zip.file("foto.txt", "oi");
    await expect(detectFromZip(await zip.generateAsync({ type: "nodebuffer" }))).rejects.toThrow(/reconheci um projeto/);
    await expect(detectFromZip(Buffer.from("isto não é um zip"))).rejects.toThrow(/\.zip/);
  });
});

describe("exportação Java encaixada no projeto do cliente", () => {
  it("usa pacotes, sufixos e executor do cliente; não gera pom, README nem CI na raiz", async () => {
    const fit = detectProject(clientSeleniumTestng());
    const r = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", runner: "testng", language: "pt" }, fit);
    const files = names(r.files);
    expect(files).not.toContain("pom.xml");
    expect(files).not.toContain("README.md");
    expect(files).not.toContain(".github/workflows/tests.yml");
    expect(files).toEqual(
      expect.arrayContaining([
        "src/test/java/com/acme/qa/autopilot/steps/CommonSteps.java",
        "src/test/java/com/acme/qa/autopilot/steps/Hooks.java",
        "src/test/java/com/acme/qa/autopilot/support/Ui.java",
        "src/test/java/com/acme/qa/autopilot/RunCucumberTest.java",
        "src/test/resources/autopilot/features/cadastro.feature",
        "autopilot/INTEGRACAO.md",
        "autopilot/dependencies.xml",
        "autopilot/env.example",
      ])
    );
    expect(r.files.get("src/test/java/com/acme/qa/autopilot/RunCucumberTest.java")).toContain('glue = "com.acme.qa.autopilot.steps"');
    expect(r.files.get("src/test/java/com/acme/qa/autopilot/RunCucumberTest.java")).toContain('features = "src/test/resources/autopilot/features"');
    // só o que falta: o cliente já tem selenium, testng, cucumber, dotenv
    const deps = r.files.get("autopilot/dependencies.xml")!;
    expect(deps).toContain("cucumber-picocontainer");
    expect(deps).not.toContain("testng");
    expect(deps).not.toContain("selenium-java");
    expect(r.files.get("autopilot/INTEGRACAO.md")).toContain("Selenium 3");
    expect(r.files.get("autopilot/INTEGRACAO.md")).toContain("mvn test -Dtest=RunCucumberTest");
  });

  it("testes simples/Page Object seguem sufixo e subpacote do cliente", async () => {
    const fit = detectProject(clientPlaywrightJunit());
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "pom", runner: "junit5" }, fit);
    const files = names(r.files);
    expect(files).toContain("src/test/java/br/com/loja/tests/autopilot/CadastroIT.java");
    expect(files).toContain("src/test/java/br/com/loja/po/autopilot/CadastroPO.java");
    const t = r.files.get("src/test/java/br/com/loja/tests/autopilot/CadastroIT.java")!;
    expect(t).toContain("package br.com.loja.tests.autopilot;");
    expect(t).toContain("import br.com.loja.po.autopilot.CadastroPO;");
    expect(t).toContain("class CadastroIT extends BaseTest");
    expect(r.files.get("autopilot/INTEGRACAO.md")).toContain("mvn test -Dtest='br.com.loja.tests.autopilot.*'");
    // o cliente já tem playwright e junit: restam só dotenv-java
    expect(r.files.get("autopilot/dependencies.xml")).toContain("dotenv-java");
    expect(r.files.get("autopilot/dependencies.xml")).not.toContain("junit-jupiter");
  });

  it("sem projeto do cliente nada muda (pom e README na raiz)", async () => {
    const r = await buildExport(sampleInput(), { framework: "playwright-java", style: "simple" });
    expect(names(r.files)).toEqual(expect.arrayContaining(["pom.xml", "README.md"]));
  });
});
