import JSZip from "jszip";
import type { Framework, Style } from "./export/options";

/**
 * Lê um projeto de testes do cliente (zip) e descobre as convenções dele: build, ferramenta, executor, BDD,
 * pacotes, pastas e nomes. Nada é executado: só leitura de texto.
 */
export interface ProjectFit {
  detectedAt: string;
  language: "java" | "typescript" | "javascript" | "python" | "unknown";
  build: "maven" | "gradle" | "npm" | "pip" | "unknown";
  javaVersion?: string;
  tool: "playwright" | "selenium" | "selenide" | "cypress" | "webdriverio" | "unknown";
  runner: "junit5" | "junit4" | "testng" | "jest" | "mocha" | "pytest" | "unknown";
  bdd: "cucumber" | "behave" | "pytest-bdd" | "none";
  style: Style;
  gherkinLanguage: "pt" | "en";
  /** só Java */
  basePackage?: string;
  testsPackage?: string;
  pagesPackage?: string;
  stepsPackage?: string;
  testSuffix: "Test" | "Tests" | "IT";
  pageSuffix: "Page" | "PO" | "Screen" | "PageObject";
  featuresDir?: string;
  /** "groupId:artifactId" encontrados no pom/gradle, para não pedir dependência repetida */
  dependencies: string[];
  versions: Record<string, string>;
  counts: { tests: number; pages: number; steps: number; features: number };
  /** frases curtas para mostrar ao usuário */
  summary: string;
  /** avisos (ex.: Selenium 3, Cucumber antigo, JUnit 4) */
  warnings: string[];
  /** opções de exportação sugeridas */
  recommended: { framework: Framework; style: Style; runner: "junit5" | "testng"; language: "pt" | "en" };
  /** o robô consegue gerar os arquivos direto nas pastas do projeto (hoje: Java) */
  placement: boolean;
}

const IGNORED = /(^|\/)(node_modules|\.git|target|build|\.gradle|\.idea|dist|venv|\.venv|__pycache__|out|\.mvn)(\/|$)/;
const TEXT = /\.(java|xml|gradle|kts|properties|feature|json|ts|tsx|js|mjs|cjs|py|txt|md|toml|cfg|yml|yaml)$/i;
const MAX_FILES = 6000;
const MAX_FILE = 300 * 1024;
const MAX_TOTAL = 25 * 1024 * 1024;

/** Remove a pasta raiz única ("projeto-main/") para que os caminhos fiquem relativos ao projeto. */
export function stripRoot(raw: Map<string, string>): Map<string, string> {
  const roots = new Set([...raw.keys()].map((p) => p.split("/")[0]));
  const strip = roots.size === 1 && [...raw.keys()].every((p) => p.includes("/")) ? [...roots][0] + "/" : "";
  if (!strip) return raw;
  const out = new Map<string, string>();
  for (const [p, c] of raw) out.set(p.slice(strip.length), c);
  return out;
}

export async function readZipText(buffer: Buffer): Promise<Map<string, string>> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error("Não consegui abrir o arquivo. Envie o projeto compactado em .zip.");
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length > MAX_FILES * 4) throw new Error("O zip tem arquivos demais. Envie sem node_modules, target ou build.");
  const raw = new Map<string, string>();
  let total = 0;
  for (const f of entries) {
    const path = f.name.replace(/\\/g, "/");
    if (IGNORED.test(path) || !TEXT.test(path) || raw.size >= MAX_FILES) continue;
    const text = await f.async("string");
    if (text.length > MAX_FILE) continue;
    total += text.length;
    if (total > MAX_TOTAL) throw new Error("Projeto grande demais para ler. Envie só as pastas src e os arquivos de build.");
    raw.set(path, text);
  }
  return stripRoot(raw);
}

const mostCommon = (list: string[]): string | undefined => {
  const n = new Map<string, number>();
  for (const x of list) n.set(x, (n.get(x) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
};

function commonPrefix(packages: string[]): string {
  if (!packages.length) return "";
  const parts = packages.map((p) => p.split("."));
  const first = parts[0];
  let i = 0;
  while (i < first.length && parts.every((p) => p[i] === first[i])) i++;
  return first.slice(0, i).join(".");
}

function mavenDeps(pom: string): { key: string; version?: string }[] {
  const props = new Map<string, string>();
  for (const m of pom.matchAll(/<([\w.\-]+)>([^<]+)<\/\1>/g)) props.set(m[1], m[2].trim());
  const out: { key: string; version?: string }[] = [];
  for (const m of pom.matchAll(/<dependency>\s*<groupId>([^<]+)<\/groupId>\s*<artifactId>([^<]+)<\/artifactId>(?:\s*<version>([^<]+)<\/version>)?/g)) {
    const v = m[3]?.trim();
    out.push({ key: `${m[1].trim()}:${m[2].trim()}`, version: v?.replace(/^\$\{(.+)\}$/, (_x, k: string) => props.get(k) || v) });
  }
  return out;
}

function gradleDeps(g: string): { key: string; version?: string }[] {
  const out: { key: string; version?: string }[] = [];
  for (const m of g.matchAll(/(?:implementation|testImplementation|api|compile|testCompile)\s*\(?\s*['"]([\w.\-]+):([\w.\-]+)(?::([\w.\-${}]+))?['"]/g)) out.push({ key: `${m[1]}:${m[2]}`, version: m[3] });
  return out;
}

const major = (v?: string) => (v ? Number((v.match(/^\D*(\d+)/) || [])[1]) || undefined : undefined);

export function detectProject(input: Map<string, string>): ProjectFit {
  const files = stripRoot(input);
  const paths = [...files.keys()];
  const text = (p: string) => files.get(p) || "";
  const has = (re: RegExp) => paths.some((p) => re.test(p));

  const pomPath = paths.find((p) => /(^|\/)pom\.xml$/.test(p) && p.split("/").length <= 2);
  const gradlePath = paths.find((p) => /(^|\/)build\.gradle(\.kts)?$/.test(p) && p.split("/").length <= 2);
  const pkgPath = paths.find((p) => /(^|\/)package\.json$/.test(p) && p.split("/").length <= 2);
  const pyPath = paths.find((p) => /(^|\/)(requirements[\w\-]*\.txt|pyproject\.toml|setup\.cfg)$/.test(p));

  const deps = [...(pomPath ? mavenDeps(text(pomPath)) : []), ...(gradlePath ? gradleDeps(text(gradlePath)) : [])];
  const dependencies = [...new Set(deps.map((d) => d.key))];
  const versions: Record<string, string> = {};
  for (const d of deps) if (d.version) versions[d.key] = d.version;
  const depText = [pomPath && text(pomPath), gradlePath && text(gradlePath)].filter(Boolean).join("\n").toLowerCase();
  const pkg = pkgPath ? text(pkgPath).toLowerCase() : "";
  const py = pyPath ? text(pyPath).toLowerCase() : "";

  // versões declaradas em package.json e requirements.txt (Maven/Gradle já estão em `deps`)
  if (pkgPath) {
    try {
      const j = JSON.parse(text(pkgPath));
      for (const [n, v] of Object.entries({ ...(j.dependencies || {}), ...(j.devDependencies || {}) })) versions[n] = String(v);
    } catch { /* package.json inválido: segue sem versões */ }
  }
  if (pyPath && /requirements/.test(pyPath)) {
    for (const m of text(pyPath).matchAll(/^\s*([A-Za-z0-9_.\-]+)\s*(?:[=<>~!]=?)\s*([\w.]+)/gm)) versions[m[1].toLowerCase()] = m[2];
  }

  const javaFiles = paths.filter((p) => p.endsWith(".java"));
  const language: ProjectFit["language"] = pomPath || gradlePath || javaFiles.length ? "java" : pkgPath ? (has(/\.tsx?$/) ? "typescript" : "javascript") : pyPath || has(/\.py$/) ? "python" : "unknown";
  const build: ProjectFit["build"] = pomPath ? "maven" : gradlePath ? "gradle" : pkgPath ? "npm" : pyPath ? "pip" : "unknown";

  // ---- ferramenta
  let tool: ProjectFit["tool"] = "unknown";
  if (language === "java") {
    if (/com\.microsoft\.playwright/.test(depText)) tool = "playwright";
    else if (/selenide/.test(depText)) tool = "selenide";
    else if (/selenium/.test(depText)) tool = "selenium";
    else if (javaFiles.some((p) => /org\.openqa\.selenium/.test(text(p)))) tool = "selenium";
    else if (javaFiles.some((p) => /com\.microsoft\.playwright/.test(text(p)))) tool = "playwright";
  } else if (language === "python") {
    tool = /playwright/.test(py) ? "playwright" : /selenium/.test(py) ? "selenium" : "unknown";
  } else {
    tool = /cypress/.test(pkg) || has(/cypress\.config\./) ? "cypress" : /@playwright\/test|playwright/.test(pkg) || has(/playwright\.config\./) ? "playwright" : /webdriverio|wdio/.test(pkg) ? "webdriverio" : "unknown";
  }

  // ---- executor
  let runner: ProjectFit["runner"] = "unknown";
  if (language === "java") {
    const imports = javaFiles.map(text).join("\n");
    if (/org\.testng/.test(depText) || /import org\.testng\./.test(imports)) runner = "testng";
    else if (/junit-jupiter|org\.junit\.jupiter/.test(depText) || /import org\.junit\.jupiter/.test(imports)) runner = "junit5";
    else if (/junit:junit|import org\.junit\.(Test|Before|After)/.test(depText + imports)) runner = "junit4";
  } else if (language === "python") runner = "pytest";
  else runner = /"jest"|jest\.config/.test(pkg) ? "jest" : /mocha/.test(pkg) ? "mocha" : "unknown";

  // ---- BDD
  const featureFiles = paths.filter((p) => p.endsWith(".feature"));
  const bdd: ProjectFit["bdd"] =
    /io\.cucumber|cucumber-java|info\.cukes/.test(depText) || /cucumber/.test(pkg) || (language === "java" && javaFiles.some((p) => /io\.cucumber|cucumber\.api/.test(text(p))))
      ? "cucumber"
      : /behave/.test(py) ? "behave" : /pytest-bdd/.test(py) ? "pytest-bdd" : featureFiles.length ? "cucumber" : "none";

  // ---- Java: pacotes e convenções
  const pkgOf = (p: string) => (text(p).match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1] || "";
  const classOf = (p: string) => (p.split("/").pop() || "").replace(/\.java$/, "");
  const testFiles = javaFiles.filter((p) => /@Test\b/.test(text(p)));
  const pageFiles = javaFiles.filter((p) => /(Page|PageObject|PO|Screen)\.java$/.test(p) || /\/(pages?|pageobjects?|screens?|po)\//i.test(p));
  const stepFiles = javaFiles.filter((p) => /io\.cucumber\.java|cucumber\.api\.java/.test(text(p)) && !/@CucumberOptions/.test(text(p)));
  const runnerFile = javaFiles.find((p) => /@CucumberOptions|@RunWith\(Cucumber|@IncludeEngines\("cucumber"\)/.test(text(p)));
  const testsPackage = mostCommon(testFiles.filter((p) => !stepFiles.includes(p)).map(pkgOf).filter(Boolean));
  const pagesPackage = mostCommon(pageFiles.map(pkgOf).filter(Boolean));
  const stepsPackage = mostCommon(stepFiles.map(pkgOf).filter(Boolean));
  const allPkgs = [testsPackage, pagesPackage, stepsPackage].filter(Boolean) as string[];
  const basePackage = language === "java" ? commonPrefix(allPkgs) || mostCommon(javaFiles.map(pkgOf).filter(Boolean)) || undefined : undefined;

  const suffixOf = <T extends string>(list: string[], options: readonly T[], fallback: T): T => {
    const hit = mostCommon(list.map(classOf).map((n) => options.find((s) => n.endsWith(s)) || "").filter(Boolean));
    return (hit as T) || fallback;
  };
  const testSuffix = suffixOf(testFiles.filter((p) => !stepFiles.includes(p)), ["Tests", "Test", "IT"] as const, "Test");
  const pageSuffix = suffixOf(pageFiles, ["PageObject", "Page", "PO", "Screen"] as const, "Page");

  // pasta dos .feature
  let featuresDir: string | undefined;
  const featureDir = mostCommon(featureFiles.map((p) => p.split("/").slice(0, -1).join("/")));
  if (featureDir) featuresDir = featureDir;
  const runnerSrc = runnerFile ? text(runnerFile) : "";
  const featuresOpt = (runnerSrc.match(/features\s*=\s*\{?\s*"([^"]+)"/) || [])[1] || (runnerSrc.match(/@SelectClasspathResource\("([^"]+)"\)/) || [])[1];
  if (featuresOpt && !featuresDir) featuresDir = featuresOpt.replace(/^classpath:/, "");

  const gherkinPt = featureFiles.some((p) => /#\s*language:\s*pt/i.test(text(p)) || /^\s*(Funcionalidade|Cen[aá]rio|Dado que|Quando|Ent[aã]o)\b/m.test(text(p)));
  const gherkinLanguage: "pt" | "en" = gherkinPt ? "pt" : "en";

  const hasPages = language === "java" ? pageFiles.length > 0 : has(/(^|\/)(pages?|pageobjects?)\//i);
  const style: Style = bdd !== "none" && (featureFiles.length > 0 || stepFiles.length > 0) ? "bdd" : hasPages ? "pom" : "simple";

  // ---- avisos
  const warnings: string[] = [];
  const selV = major(versions["org.seleniumhq.selenium:selenium-java"]);
  if (tool === "selenium" && selV && selV < 4) warnings.push(`O projeto usa Selenium ${selV}. Os testes gerados usam Selenium 4 (atualize a dependência).`);
  const cucV = major(versions["io.cucumber:cucumber-java"]);
  if (bdd === "cucumber" && language === "java" && ((cucV && cucV < 6) || /info\.cukes/.test(depText))) warnings.push("O projeto usa um Cucumber antigo. Os passos gerados usam Cucumber 7 (io.cucumber.java.en).");
  if (runner === "junit4") warnings.push("O projeto usa JUnit 4. Os testes gerados usam JUnit 5 (adicione a dependência) ou, se preferir, TestNG.");
  if (tool === "selenide") warnings.push("O projeto usa Selenide. Os testes gerados usam Selenium puro (o Selenide já traz o Selenium).");
  const javaVersion = (depText.match(/<(?:maven\.compiler\.(?:release|source)|java\.version)>\s*([\d.]+)\s*</) || depText.match(/sourcecompatibility\s*=\s*['"]?([\d.]+)/) || depText.match(/languageversion\.set\(javalanguageversion\.of\((\d+)\)/) || [])[1];
  if (javaVersion && language === "java" && (major(javaVersion) || 17) < 11) warnings.push(`Java ${javaVersion}: os testes gerados precisam de Java 11 ou superior.`);

  // ---- recomendação de exportação
  const recRunner: "junit5" | "testng" = runner === "testng" ? "testng" : "junit5";
  let framework: Framework = "playwright";
  if (language === "java") framework = tool === "playwright" ? "playwright-java" : "selenium-java";
  else if (language === "python") framework = "playwright-python";
  else framework = tool === "cypress" ? "cypress" : "playwright";
  let recStyle: Style = style;
  if (framework === "playwright-python" && recStyle === "bdd") recStyle = hasPages ? "pom" : "simple";
  const placement = language === "java";

  const javaTests = testFiles.filter((p) => !stepFiles.includes(p)).length;
  const otherTests = paths.filter((p) => /\.(spec|test)\.[tj]sx?$|(^|\/)test_[\w]+\.py$/.test(p)).length;
  const otherPages = paths.filter((p) => /(^|\/)(pages?|pageobjects?)\//i.test(p) && !p.endsWith(".java")).length;
  const counts = { tests: javaTests + otherTests, pages: language === "java" ? pageFiles.length : otherPages, steps: stepFiles.length, features: featureFiles.length };

  const toolLabel = { playwright: "Playwright", selenium: "Selenium", selenide: "Selenide", cypress: "Cypress", webdriverio: "WebdriverIO", unknown: "ferramenta não identificada" }[tool];
  const parts = [
    { maven: "Maven", gradle: "Gradle", npm: "npm", pip: "pip", unknown: "" }[build],
    { java: javaVersion ? `Java ${javaVersion}` : "Java", typescript: "TypeScript", javascript: "JavaScript", python: "Python", unknown: "" }[language],
    toolLabel,
    { junit5: "JUnit 5", junit4: "JUnit 4", testng: "TestNG", jest: "Jest", mocha: "Mocha", pytest: "pytest", unknown: "" }[runner],
    bdd === "cucumber" ? `Cucumber (${gherkinLanguage === "pt" ? "português" : "inglês"})` : bdd === "behave" ? "Behave" : bdd === "pytest-bdd" ? "pytest-bdd" : "",
    style === "pom" ? `Page Object (sufixo ${pageSuffix})` : style === "bdd" ? "BDD" : "testes diretos",
    basePackage ? `pacote ${basePackage}` : "",
  ].filter(Boolean);

  return {
    detectedAt: new Date().toISOString(),
    language,
    build,
    javaVersion,
    tool,
    runner,
    bdd,
    style,
    gherkinLanguage,
    basePackage,
    testsPackage,
    pagesPackage,
    stepsPackage,
    testSuffix,
    pageSuffix,
    featuresDir,
    dependencies,
    versions,
    counts,
    summary: parts.join(" · "),
    warnings,
    recommended: { framework, style: recStyle, runner: recRunner, language: gherkinLanguage },
    placement,
  };
}

export async function detectFromZip(buffer: Buffer): Promise<ProjectFit> {
  const files = await readZipText(buffer);
  if (files.size === 0) throw new Error("Não encontrei arquivos de código neste zip.");
  const fit = detectProject(files);
  if (fit.language === "unknown") throw new Error("Não reconheci um projeto de testes (Maven, Gradle, npm ou Python) neste zip.");
  return fit;
}
