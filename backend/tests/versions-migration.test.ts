jest.mock("../src/config/db", () => ({ prisma: {} }));
import { buildExport, normalizeOptions } from "../src/services/export";
import { normalizeVersions, compareVersions } from "../src/services/export/versions";
import { detectProject } from "../src/services/project-detect.service";
import { sampleInput } from "./fixtures-export";
import { clientLegacy, clientNodeOld, clientSeleniumTestng } from "./fixtures-client";

describe("versões das bibliotecas", () => {
  it("normaliza: só ids conhecidos e valores seguros; Maven não aceita latest", () => {
    expect(normalizeVersions({ cypress: "latest", "selenium-java": "latest", evil: "1.0", typescript: "5.6.2; rm -rf" })).toEqual({ cypress: "latest" });
    expect(normalizeOptions({ versions: { "selenium-java": "4.27.0" } }).versions).toEqual({ "selenium-java": "4.27.0" });
    expect(compareVersions("3.141.59", "4.25.0")).toBe(-1);
    expect(compareVersions("^13.15.0", "13.2.0")).toBe(1);
  });

  it("Java: a versão escolhida vai para o pom.xml; padrão quando não escolhe", async () => {
    const r = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", runner: "junit5", versions: { "selenium-java": "4.27.0", junit5: "5.10.3", "cucumber-jvm": "7.18.0" } });
    const pom = r.files.get("pom.xml")!;
    expect(pom).toMatch(/<artifactId>selenium-java<\/artifactId>\s*<version>4\.27\.0</);
    expect(pom).toMatch(/<artifactId>junit-jupiter<\/artifactId>\s*<version>5\.10\.3</);
    expect(pom).toMatch(/<artifactId>cucumber-picocontainer<\/artifactId>\s*<version>7\.18\.0</);
    expect(pom).toMatch(/<artifactId>junit-platform-suite<\/artifactId>\s*<version>1\.10\.3</);
    const def = await buildExport(sampleInput(), { framework: "selenium-java", style: "simple" });
    expect(def.files.get("pom.xml")).toMatch(/<artifactId>selenium-java<\/artifactId>\s*<version>4\.25\.0</);
  });

  it("não vaza a versão de uma exportação para a seguinte", async () => {
    await buildExport(sampleInput(), { framework: "playwright-java", versions: { "playwright-java": "1.50.0" } });
    const next = await buildExport(sampleInput(), { framework: "playwright-java" });
    expect(next.files.get("pom.xml")).toMatch(/<artifactId>playwright<\/artifactId>\s*<version>1\.48\.0</);
  });

  it("TypeScript e Python: versão exata, latest e faixa", async () => {
    const pw = await buildExport(sampleInput(), { framework: "playwright", versions: { "playwright-ts": "1.49.1", typescript: "latest" } });
    const pkg = JSON.parse(pw.files.get("package.json")!);
    expect(pkg.devDependencies["@playwright/test"]).toBe("1.49.1");
    expect(pkg.devDependencies.typescript).toBe("latest");
    const cy = await buildExport(sampleInput(), { framework: "cypress", versions: { cypress: "^14.0.0" } });
    expect(JSON.parse(cy.files.get("package.json")!).devDependencies.cypress).toBe("^14.0.0");
    const py = await buildExport(sampleInput(), { framework: "playwright-python", versions: { pytest: "8.3.0", "pytest-playwright": "latest" } });
    const req = py.files.get("requirements.txt")!;
    expect(req).toContain("pytest==8.3.0\n");
    expect(req).toMatch(/pytest-playwright\n/);
  });

  it("README de cada projeto lista as versões e como atualizar", async () => {
    const j = await buildExport(sampleInput(), { framework: "selenium-java", style: "simple", versions: { "selenium-java": "4.27.0" } });
    expect(j.files.get("README.md")).toContain("| Selenium (Java) | `4.27.0` |");
    expect(j.files.get("README.md")).toContain("mvn versions:display-dependency-updates");
    const n = await buildExport(sampleInput(), { framework: "cypress", language: "en" });
    expect(n.files.get("README.md")).toContain("npm outdated");
    expect(n.files.get("README.md")).toContain("| Cypress | `^13.15.0` |");
    const p = await buildExport(sampleInput(), { framework: "playwright-python" });
    expect(p.files.get("README.md")).toContain("pip list --outdated");
  });
});

describe("versões do cliente", () => {
  it("adota a versão do cliente quando ela serve (mesma versão principal) e não mexe nas antigas", async () => {
    const fit = detectProject(clientSeleniumTestng());
    // cliente: TestNG 7.8.0, Cucumber 7.14.0, Selenium 3 (não serve)
    const r = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", runner: "testng" }, fit);
    const deps = r.files.get("autopilot/dependencies.xml")!;
    expect(deps).toMatch(/<artifactId>cucumber-picocontainer<\/artifactId>\s*<version>7\.14\.0</);
    expect(r.files.get("autopilot/INTEGRACAO.md")).not.toContain("7.20.1");
    expect(r.files.get("autopilot/INTEGRACAO.md")).toContain("Selenium 3");
    // o que o usuário escolheu na tela vence a do cliente
    const r2 = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", runner: "testng", versions: { "cucumber-jvm": "7.20.1" } }, fit);
    expect(r2.files.get("autopilot/dependencies.xml")).toMatch(/<artifactId>cucumber-picocontainer<\/artifactId>\s*<version>7\.20\.1</);
  });
});

describe("guia de migração", () => {
  it("Selenium 3 + JUnit 4 + Cucumber antigo → guia com o que quebra", async () => {
    const fit = detectProject(clientLegacy());
    expect(fit.versions["org.seleniumhq.selenium:selenium-java"]).toBe("3.141.59");
    const r = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", runner: "junit5" }, fit);
    const md = r.files.get("autopilot/MIGRACAO.md")!;
    expect(md).toContain("| Selenium (Java) | 3.141.59 | 4.25.0 |");
    expect(md).toContain("Duration.ofSeconds(10)");
    expect(md).toContain("@BeforeEach");
    expect(md).toContain("info.cukes");
    expect(md).toContain("junit-vintage-engine");
    expect(r.files.get("autopilot/INTEGRACAO.md")).toContain("MIGRACAO.md");
  });

  it("sem versão mais antiga não gera guia; Cypress 9 → 13 gera na raiz", async () => {
    const ok = await buildExport(sampleInput(), { framework: "selenium-java", style: "bdd", runner: "testng", versions: { "selenium-java": "3.141.59" } }, detectProject(clientSeleniumTestng()));
    expect([...ok.files.keys()]).not.toContain("autopilot/MIGRACAO.md");
    const cy = await buildExport(sampleInput(), { framework: "cypress", language: "en" }, detectProject(clientNodeOld()));
    const md = cy.files.get("MIGRACAO.md")!;
    expect(md).toContain("| Cypress | ^9.7.0 | ^13.15.0 |");
    expect(md).toContain("cypress.config.ts");
    expect(md).toContain("cy.intercept");
  });
});
