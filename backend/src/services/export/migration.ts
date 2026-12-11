import type { ProjectFit } from "../project-detect.service";
import type { Plan } from "./plan";
import { LIBS, Lib, chosen, compareVersions, libsFor } from "./versions";

/** Versão que o projeto do cliente usa hoje para a biblioteca (se der para saber). */
export function clientVersion(fit: ProjectFit, lib: Lib): string | undefined {
  const v = fit.versions || {};
  if (lib.id === "junit5") return v[lib.pkg] || (fit.runner === "junit4" ? v["junit:junit"] || "4" : undefined);
  if (lib.id === "cucumber-jvm") return v[lib.pkg] || v["info.cukes:cucumber-java"];
  if (lib.id === "playwright-ts") return v["@playwright/test"] || v["playwright"];
  if (lib.id === "pytest-playwright") return v["pytest-playwright"];
  return v[lib.pkg];
}

/**
 * Versões que o projeto do cliente já usa e que servem para o código gerado (mesma versão principal do padrão).
 * Nesses casos o robô adota a versão do cliente em vez de impor a dele; versões de outra "geração" (Selenium 3,
 * JUnit 4…) ficam de fora e entram no guia de migração.
 */
export function adoptClientVersions(opts: import("./options").ExportOptions, fit: ProjectFit): Record<string, string> {
  const out: Record<string, string> = {};
  for (const lib of LIBS.filter((l) => l.when(opts))) {
    const v = clientVersion(fit, lib);
    if (!v || opts.versions[lib.id]) continue;
    const exact = /^\^?~?(\d+(?:\.\d+){0,2})$/.test(v) ? v : /^\d+(?:\.\d+){0,2}$/.test(v) ? v : null;
    if (!exact) continue; // ${variável} não resolvida, intervalo ou valor estranho
    if (lib.eco === "maven" && !/^\d+\.\d+(\.\d+)?$/.test(exact)) continue;
    if (Number(exact.replace(/^[^\d]*/, "").split(".")[0]) !== Number(lib.def.replace(/^[^\d]*/, "").split(".")[0])) continue;
    if (exact.replace(/^[\^~]/, "") === lib.def.replace(/^[\^~]/, "")) continue;
    out[lib.id] = exact;
  }
  return out;
}

const clean = (s: string) => (s.match(/\d+(\.\d+){0,2}/) || [""])[0];
const major = (s: string) => Number(clean(s).split(".")[0]) || 0;

interface Note { lib: string; when: (from: string, to: string) => boolean; pt: string[]; en: string[] }

/** Mudanças que costumam quebrar ao subir de versão. Só o que importa para testes de interface. */
const NOTES: Note[] = [
  {
    lib: "selenium-java",
    when: (f, t) => major(f) < 4 && major(t) >= 4,
    pt: [
      "`new WebDriverWait(driver, 10)` passa a receber `Duration`: `new WebDriverWait(driver, Duration.ofSeconds(10))`. O mesmo vale para `implicitlyWait`, `pageLoadTimeout` e `setScriptTimeout`.",
      "`DesiredCapabilities` está obsoleto: use `ChromeOptions`, `FirefoxOptions` ou `EdgeOptions`.",
      "O Selenium Manager baixa o driver sozinho: o WebDriverManager e o `System.setProperty(\"webdriver.chrome.driver\", …)` deixam de ser necessários.",
      "`FindsBy`/`PageFactory` continuam existindo, mas os localizadores relativos (`RelativeLocator`) e o `driver.switchTo().newWindow()` são novos e simplificam fluxos com abas.",
      "As dependências `selenium-chrome-driver`, `selenium-api` etc. vêm dentro de `selenium-java`; remova as versões antigas avulsas para não misturar 3.x com 4.x.",
    ],
    en: [
      "`new WebDriverWait(driver, 10)` now takes a `Duration`: `new WebDriverWait(driver, Duration.ofSeconds(10))`. Same for `implicitlyWait`, `pageLoadTimeout` and `setScriptTimeout`.",
      "`DesiredCapabilities` is deprecated: use `ChromeOptions`, `FirefoxOptions` or `EdgeOptions`.",
      "Selenium Manager downloads the driver by itself: WebDriverManager and `System.setProperty(\"webdriver.chrome.driver\", …)` are no longer needed.",
      "Relative locators (`RelativeLocator`) and `driver.switchTo().newWindow()` are new and simplify multi-tab flows.",
      "The driver artifacts ship inside `selenium-java`; remove old standalone versions so 3.x and 4.x are not mixed.",
    ],
  },
  {
    lib: "junit5",
    when: (f, t) => major(f) <= 4 && major(t) >= 5,
    pt: [
      "Pacote: `org.junit.Test` → `org.junit.jupiter.api.Test`; `org.junit.Assert` → `org.junit.jupiter.api.Assertions` (a mensagem passa a ser o **último** argumento).",
      "`@Before`/`@After` → `@BeforeEach`/`@AfterEach`; `@BeforeClass`/`@AfterClass` → `@BeforeAll`/`@AfterAll`; `@Ignore` → `@Disabled`.",
      "`@RunWith`, `@Rule` e `@ClassRule` → `@ExtendWith` e extensões. Parametrização: `@ParameterizedTest` com `@ValueSource`/`@CsvSource`.",
      "Para migrar aos poucos, adicione `junit-vintage-engine`: testes JUnit 4 e 5 rodam juntos até você converter tudo.",
      "Use o Surefire 3.x (já configurado nos arquivos gerados); versões antigas não descobrem testes JUnit 5.",
    ],
    en: [
      "Package: `org.junit.Test` → `org.junit.jupiter.api.Test`; `org.junit.Assert` → `org.junit.jupiter.api.Assertions` (the message is now the **last** argument).",
      "`@Before`/`@After` → `@BeforeEach`/`@AfterEach`; `@BeforeClass`/`@AfterClass` → `@BeforeAll`/`@AfterAll`; `@Ignore` → `@Disabled`.",
      "`@RunWith`, `@Rule` and `@ClassRule` → `@ExtendWith` and extensions. Parameterised tests: `@ParameterizedTest` with `@ValueSource`/`@CsvSource`.",
      "To migrate gradually add `junit-vintage-engine`: JUnit 4 and 5 tests run together until you convert everything.",
      "Use Surefire 3.x (already set in the generated files); old versions do not discover JUnit 5 tests.",
    ],
  },
  {
    lib: "cucumber-jvm",
    when: (f, t) => major(f) < 5 && major(t) >= 5,
    pt: [
      "Grupo Maven: `info.cukes` → `io.cucumber`. Pacotes: `cucumber.api.java.*` → `io.cucumber.java.*`; `cucumber.api.junit.Cucumber` → runner do JUnit Platform (`@Suite` + `@IncludeEngines(\"cucumber\")`) ou, no JUnit 4, `io.cucumber.junit.Cucumber`.",
      "`cucumber.api.PendingException` → `io.cucumber.java.PendingException`; `cucumber.api.DataTable` → `io.cucumber.datatable.DataTable`.",
      "`cucumber-picocontainer` (ou Spring) precisa ter a mesma versão do `cucumber-java`.",
    ],
    en: [
      "Maven group: `info.cukes` → `io.cucumber`. Packages: `cucumber.api.java.*` → `io.cucumber.java.*`; `cucumber.api.junit.Cucumber` → JUnit Platform runner (`@Suite` + `@IncludeEngines(\"cucumber\")`) or, on JUnit 4, `io.cucumber.junit.Cucumber`.",
      "`cucumber.api.PendingException` → `io.cucumber.java.PendingException`; `cucumber.api.DataTable` → `io.cucumber.datatable.DataTable`.",
      "`cucumber-picocontainer` (or Spring) must have the same version as `cucumber-java`.",
    ],
  },
  {
    lib: "cucumber-jvm",
    when: (f, t) => major(f) >= 5 && major(f) < 7 && major(t) >= 7,
    pt: [
      "Cucumber 7 exige `cucumber-junit-platform-engine` para JUnit 5 e passa a ignorar propriedades antigas de `cucumber.properties`; confira `cucumber.glue`, `cucumber.plugin` e `cucumber.filter.tags`.",
      "Tags: o filtro passa a ser `cucumber.filter.tags` (antes `cucumber.options --tags`).",
    ],
    en: [
      "Cucumber 7 needs `cucumber-junit-platform-engine` for JUnit 5 and ignores some old `cucumber.properties` keys; review `cucumber.glue`, `cucumber.plugin` and `cucumber.filter.tags`.",
      "Tag filtering is now `cucumber.filter.tags` (formerly `cucumber.options --tags`).",
    ],
  },
  {
    lib: "testng",
    when: (f, t) => major(f) < 7 && major(t) >= 7,
    pt: ["TestNG 7 exige Java 8+ (versões recentes pedem Java 11+). Os `testng.xml` continuam válidos; revise `parallel` e `data-provider-thread-count` se usar paralelismo.", "Troque o `<!DOCTYPE>` do `testng.xml` por `https://testng.org/testng-1.0.dtd`."],
    en: ["TestNG 7 needs Java 8+ (recent releases need Java 11+). `testng.xml` files stay valid; review `parallel` and `data-provider-thread-count` if you use parallelism.", "Change the `testng.xml` `<!DOCTYPE>` to `https://testng.org/testng-1.0.dtd`."],
  },
  {
    lib: "playwright-java",
    when: () => true,
    pt: ["Depois de atualizar, reinstale os navegadores: `mvn exec:java -e -D exec.mainClass=com.microsoft.playwright.CLI -D exec.args=\"install chromium\"` (ou deixe o primeiro teste baixar sozinho).", "Prefira `Locator` (`page.locator(...)`) a `ElementHandle`/`page.click(selector)`: é o que os testes gerados usam, com espera automática."],
    en: ["After upgrading, reinstall the browsers: `mvn exec:java -e -D exec.mainClass=com.microsoft.playwright.CLI -D exec.args=\"install chromium\"` (or let the first test download them).", "Prefer `Locator` (`page.locator(...)`) over `ElementHandle`/`page.click(selector)`: it is what the generated tests use, with auto-waiting."],
  },
  {
    lib: "playwright-ts",
    when: () => true,
    pt: ["Depois de atualizar rode `npx playwright install` (os navegadores mudam a cada versão).", "`page.waitForNavigation` e `page.$` estão obsoletos: use `page.waitForURL` e `page.locator`. Exige Node 18+."],
    en: ["After upgrading run `npx playwright install` (browsers change with each version).", "`page.waitForNavigation` and `page.$` are deprecated: use `page.waitForURL` and `page.locator`. Needs Node 18+."],
  },
  {
    lib: "cypress",
    when: (f, t) => major(f) < 10 && major(t) >= 10,
    pt: [
      "`cypress.json` → `cypress.config.ts`; `integrationFolder` → `e2e.specPattern`; a pasta `cypress/integration` vira `cypress/e2e`; `cypress/support/index.js` vira `cypress/support/e2e.ts`.",
      "`cy.route`/`cy.server` foram removidos: use `cy.intercept`. Plugins `plugins/index.js` passam a ser configurados em `setupNodeEvents`.",
    ],
    en: [
      "`cypress.json` → `cypress.config.ts`; `integrationFolder` → `e2e.specPattern`; `cypress/integration` becomes `cypress/e2e`; `cypress/support/index.js` becomes `cypress/support/e2e.ts`.",
      "`cy.route`/`cy.server` were removed: use `cy.intercept`. `plugins/index.js` moves to `setupNodeEvents`.",
    ],
  },
  {
    lib: "cucumber-js",
    when: (f, t) => major(f) < major(t),
    pt: ["Versões novas do `@cucumber/cucumber` exigem Node 18+ e leem a configuração de `cucumber.cjs`/`cucumber.js`; confira `require`, `format` e `publishQuiet`."],
    en: ["Newer `@cucumber/cucumber` versions need Node 18+ and read config from `cucumber.cjs`/`cucumber.js`; check `require`, `format` and `publishQuiet`."],
  },
  {
    lib: "pytest",
    when: (f, t) => major(f) < major(t),
    pt: ["pytest 8 remove comportamentos obsoletos: rode com `-W error::pytest.PytestRemovedIn9Warning` antes de subir e corrija os avisos. Exige Python 3.8+ (use 3.10+ nos arquivos gerados)."],
    en: ["pytest 8 removes deprecated behaviour: run with `-W error::pytest.PytestRemovedIn9Warning` before upgrading and fix the warnings. Needs Python 3.8+ (use 3.10+ with the generated files)."],
  },
];

export interface MigrationItem { lib: Lib; from: string; to: string; older: boolean }

export function migrationItems(plan: Plan, fit: ProjectFit): MigrationItem[] {
  const items: MigrationItem[] = [];
  for (const { lib, version } of libsFor(plan.opts)) {
    const from = clientVersion(fit, lib);
    if (!from) continue;
    const to = version === "latest" ? "latest" : version;
    const older = to === "latest" ? true : compareVersions(clean(from) || "0", clean(to) || "0") < 0;
    items.push({ lib, from, to, older });
  }
  return items;
}

/** Guia de migração em Markdown; null se o cliente já está na versão escolhida (ou mais nova) em tudo. */
export function buildMigration(plan: Plan, fit: ProjectFit): string | null {
  const applies = (i: MigrationItem) => NOTES.some((n) => n.lib === i.lib.id && (i.to === "latest" ? true : n.when(i.from, i.to)));
  // só vale um guia quando há salto de versão principal ou mudança conhecida (minor/patch sem novidade não gera ruído)
  const items = migrationItems(plan, fit).filter((i) => i.older && (i.to === "latest" || major(i.from) < major(i.to) || applies(i)));
  if (!items.length) return null;
  const en = plan.opts.language === "en";
  const L = (pt: string, e: string) => (en ? e : pt);
  const maven = items.filter((i) => i.lib.eco === "maven");
  const rows = items.map((i) => `| ${i.lib.label} | ${i.from} | ${i.to} |`).join("\n");
  const notes = items.flatMap((i) => {
    const hit = NOTES.filter((n) => n.lib === i.lib.id && (i.to === "latest" ? true : n.when(i.from, i.to)));
    return hit.length ? [`### ${i.lib.label}: ${i.from} → ${i.to}\n\n${hit.flatMap((n) => (en ? n.en : n.pt)).map((l) => `- ${l}`).join("\n")}`] : [];
  });
  const junit4 = fit.runner === "junit4" && plan.opts.runner === "junit5";
  const steps = [
    L("Crie uma branch e confirme que os testes atuais passam **antes** de mexer.", "Create a branch and make sure the current tests pass **before** changing anything."),
    maven.length
      ? L("Atualize as versões destas dependências no seu build (valores na tabela acima) e rode `mvn -U clean test`.", "Update these dependency versions in your build (values in the table above) and run `mvn -U clean test`.")
      : L("Atualize as versões no `package.json`/`requirements.txt` (tabela acima), reinstale e rode os testes.", "Update the versions in `package.json`/`requirements.txt` (table above), reinstall and run the tests."),
    L("Corrija primeiro os erros de compilação/importação, depois os avisos de depreciação (os itens abaixo listam os mais comuns).", "Fix compile/import errors first, then deprecation warnings (the items below list the most common)."),
    L("Migre uma classe ou feature por vez; os arquivos gerados pelo Autopilot já usam as APIs novas e servem de exemplo.", "Migrate one class or feature at a time; the Autopilot-generated files already use the new APIs and serve as examples."),
    ...(junit4 ? [L("Mantenha o `junit-vintage-engine` enquanto houver testes JUnit 4.", "Keep `junit-vintage-engine` while JUnit 4 tests remain.")] : []),
  ];
  return `# ${L("Guia de migração", "Migration guide")}

${L("O robô comparou as versões do projeto do cliente com as versões escolhidas para os testes novos.", "The robot compared the client project's versions with the versions chosen for the new tests.")}
${L("Nada no projeto existente foi alterado: este guia diz o que ajustar quando o cliente decidir subir de versão.", "Nothing in the existing project was changed: this guide says what to adjust when the client decides to upgrade.")}

| ${L("Biblioteca", "Library")} | ${L("Hoje no cliente", "Client today")} | ${L("Destino", "Target")} |
|---|---|---|
${rows}

## ${L("Passo a passo", "Step by step")}

${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}

## ${L("O que costuma quebrar", "What usually breaks")}

${notes.length ? notes.join("\n\n") : L("Nenhuma mudança incompatível conhecida para estes saltos de versão.", "No known breaking changes for these version jumps.")}

${L("As versões acima não foram consultadas na internet: confira as notas de lançamento oficiais antes de fechar a migração.", "The versions above were not looked up online: check the official release notes before finishing the migration.")}
`;
}

export { LIBS, chosen };
