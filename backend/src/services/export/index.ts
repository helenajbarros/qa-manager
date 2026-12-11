import * as prettier from "prettier";
import { ExportInput, Plan, buildPlan } from "./plan";
import { ExportOptions, FRAMEWORKS, normalizeOptions } from "./options";
import { t } from "./i18n";
import { playwrightProject } from "./pw-ts";
import { bddProject } from "./bdd-ts";
import { cypressProject } from "./cypress";
import { toJavaScript } from "./js-convert";
import { pythonProject } from "./pw-py";
import { setVersions, libsFor } from "./versions";
import { buildMigration, adoptClientVersions } from "./migration";
import { javaProject, javaRunSteps, javaStructure, javaFitFiles } from "./java";
import type { ProjectFit } from "../project-detect.service";
import { readmeSection, historyDoc } from "./changes";

export { ExportInput, ExportCase } from "./plan";
export { ExportOptions, normalizeOptions, DEFAULT_OPTIONS, FRAMEWORKS } from "./options";

export interface ExportResult {
  files: Map<string, string>;
  warnings: string[];
  total: number;
  /** testes incluídos, por módulo */
  tree: { path: string; count: number }[];
}

function envExample(plan: Plan): string {
  const e = plan.env;
  const lines = plan.profiles.map((p) => `${e.user(p.profile)}=${p.username}\n${e.pass(p.profile)}=`).join("\n");
  const L = plan.opts.language === "en";
  return `# ${L ? 'Copy to ".env" and fill in. The .env file is NOT committed.' : 'Copie para ".env" e preencha. O .env NÃO vai para o Git.'}
BASE_URL=${plan.baseUrl}
LOGIN_URL=${plan.loginUrl}
# ${L ? "Profile used to sign in before authenticated tests" : "Perfil usado para entrar antes dos testes autenticados"}
${e.defaultProfile}=${plan.mainProfile}

# ${L ? "Test accounts (use staging accounts only)" : "Acessos de teste (use só contas de homologação)"}
${lines || `${e.user("admin")}=\n${e.pass("admin")}=`}
`;
}

function versionsSection(plan: Plan): string {
  const o = plan.opts;
  const en = o.language === "en";
  const rows = libsFor(o).map(({ lib, version }) => `| ${lib.label} | \`${version}\` |`).join("\n");
  const java = o.framework === "playwright-java" || o.framework === "selenium-java";
  const py = o.framework === "playwright-python";
  const runtime = java ? "JDK 17+, Maven 3.9+" : py ? "Python 3.10+" : "Node.js 18+";
  const check = java ? "`mvn versions:display-dependency-updates`" : py ? "`pip list --outdated`" : "`npm outdated`";
  const where = java ? "`pom.xml`" : py ? "`requirements.txt`" : "`package.json`";
  return `${en ? "The code was written against these versions (chosen when exporting):" : "O código foi escrito para estas versões (escolhidas na exportação):"}

| ${en ? "Library" : "Biblioteca"} | ${en ? "Version" : "Versão"} |
|---|---|
${rows}

${en ? `Runtime: ${runtime}. To update: change the version in ${where}, run the tests and read the release notes; list what is outdated with ${check}.` : `Ambiente: ${runtime}. Para atualizar: troque a versão no ${where}, rode os testes e leia as notas de lançamento; veja o que está desatualizado com ${check}.`}
${plan.fit ? (en ? "\nThe client's project uses older versions of some libraries: see MIGRACAO.md.\n" : "\nO projeto do cliente usa versões mais antigas de algumas bibliotecas: veja MIGRACAO.md.\n") : ""}`;
}

function readme(plan: Plan, tree: ExportResult["tree"], runSteps: string, structure: string): string {
  const o = plan.opts;
  const L = t(o.language);
  const en = o.language === "en";
  const rep = plan.input.report;
  const fw = FRAMEWORKS.find((f) => f.id === o.framework)!;
  const date = new Date().toLocaleDateString(o.language === "en" ? "en-US" : "pt-BR");
  const java = o.framework === "playwright-java" || o.framework === "selenium-java";
  const style = java
    ? {
        simple: en ? "Style: simple tests (one JUnit class per module, in `src/test/java/qa/tests/`)." : "Estilo: testes simples (uma classe JUnit por módulo, em `src/test/java/qa/tests/`).",
        pom: en ? "Style: Page Object Model — each screen's elements and actions in `src/test/java/qa/pages/`; tests only describe the flow." : "Estilo: Page Object Model — elementos e ações de cada tela em `src/test/java/qa/pages/`; os testes só descrevem o fluxo.",
        bdd: en ? "Style: BDD with Cucumber — Gherkin scenarios in `src/test/resources/features/`, reusable steps in `src/test/java/qa/steps/`, named elements in `Locators.java`." : "Estilo: BDD com Cucumber — cenários em Gherkin em `src/test/resources/features/`, passos reutilizáveis em `src/test/java/qa/steps/`, elementos nomeados em `Locators.java`.",
      }[o.style]
    : { simple: L.styleSimple, pom: L.stylePom, bdd: L.styleBdd }[o.style];
  const envVars = [
    "BASE_URL, LOGIN_URL",
    plan.env.defaultProfile,
    ...plan.profiles.flatMap((p) => [plan.env.user(p.profile), plan.env.pass(p.profile)]),
  ];
  return `# ${L.readmeTitle(plan.input.projectName)}

${L.generatedBy(`${fw.label} (${fw.language})`, date)}
${rep && !o.clientReady ? `\n${L.lastRun(new Date(rep.createdAt).toLocaleString(o.language === "en" ? "en-US" : "pt-BR"), rep.totalTests, rep.passed, rep.failed, rep.regressions || 0)}\n` : ""}
${style}

## ${L.howToRun}

${runSteps}

## ${L.envTitle}

${envVars.map((v) => `- \`${v}\``).join("\n")}

## ${L.structure}

\`\`\`
${structure}
${tree.map((x) => `  ${x.path.padEnd(36)} ${x.count}`).join("\n")}
\`\`\`

${readmeSection(plan.input.changes, o.language)}## ${en ? "Versions" : "Versões"}

${versionsSection(plan)}

## ${L.notes}

- ${L.noPasswords}
${o.clientReady ? "" : `- ${L.failedNotes}\n`}- ${L.snapshot}
${o.quality && (o.framework === "playwright" || o.framework === "cypress") ? `- ${L.qualityNote}\n` : ""}${plan.warnings.length ? `\n## ${L.exportWarnings}\n\n${[...new Set(plan.warnings)].map((w) => `- ${w}`).join("\n")}\n` : ""}`;
}

function resultDoc(plan: Plan): string {
  const L = t(plan.opts.language);
  const rep = plan.input.report;
  const rows = plan.groups
    .flatMap((g) => g.cases.map((c) => `| ${g.name} | ${c.title.replace(/\|/g, "\\|")} | ${c.failedNote ? "❌" : "✅"} |`))
    .join("\n");
  return `# ${L.reportTitle}\n\n${rep ? L.lastRun(new Date(rep.createdAt).toLocaleString(), rep.totalTests, rep.passed, rep.failed, rep.regressions || 0) + "\n\n" : ""}| Module | Test | Status |\n|---|---|---|\n${rows}\n`;
}

async function pretty(path: string, content: string): Promise<string> {
  const parser = path.endsWith(".ts") ? "typescript" : path.endsWith(".js") || path.endsWith(".mjs") ? "babel" : path === "package.json" ? "json-stringify" : path.endsWith(".json") ? "json" : null;
  if (!parser) return content;
  try {
    return await prettier.format(content, { parser, singleQuote: true, printWidth: 100, trailingComma: "all", semi: true });
  } catch {
    return content; // melhor entregar sem formatar do que falhar a exportação
  }
}

export async function buildExport(input: ExportInput, rawOptions: Partial<ExportOptions> | any = {}, fit: ProjectFit | null = null): Promise<ExportResult> {
  const opts = normalizeOptions(rawOptions);
  // versões do projeto do cliente que servem ao código gerado são adotadas (o que o usuário escolheu na tela vence)
  if (fit) opts.versions = { ...adoptClientVersions(opts, fit), ...opts.versions };
  setVersions(opts.versions);
  const plan = buildPlan(input, opts);
  plan.fit = fit;
  if (plan.totalCases === 0) throw new Error("Nenhum teste restou após os filtros escolhidos.");
  // BDD e Java ainda não têm equivalente da verificação de celular/tablet: o caso sai marcado como pendente (nunca como verde falso)
  if (opts.style === "bdd" || opts.framework === "playwright-java" || opts.framework === "selenium-java") {
    for (const g of plan.groups) for (const c of g.cases) {
      c.recipe.steps = c.recipe.steps.map((st: any) =>
        st.k === "responsive" || st.k === "expectResponsive" ? { k: "raw", code: "responsividade (celular/tablet): disponível nos exportadores Playwright/Cypress/Python em estilo simples ou Page Object" } : st
      );
      c.recipe.rawCount = c.recipe.steps.filter((st: any) => st.k === "raw").length;
    }
    plan.uses.responsive = false;
  }
  const warnings: string[] = [];
  let files: Map<string, string>;
  let run = "";
  let structure = "";

  if (opts.framework === "playwright" && opts.style === "bdd") {
    files = bddProject(plan, warnings);
    run = `1. Node.js 18+ + VS Code (extension "Cucumber").\n2. \`npm install\` and \`npm run browsers:install\`\n3. \`cp .env.example .env\` (Windows: \`copy .env.example .env\`)\n4. \`npm test\` · \`npm run test:dry\` (${opts.language === "en" ? "checks that every step has a definition" : "confere se todos os passos têm definição"}) · ${opts.language === "en" ? "report in" : "relatório em"} \`reports/cucumber.html\``;
    structure = "features/*.feature  features/steps  features/support  src/locators";
  } else if (opts.framework === "playwright") {
    files = playwrightProject(plan, warnings);
    const L = t(opts.language);
    run = `1. Node.js 18+ + VS Code.\n2. \`npm install\` and \`npm run browsers:install\`\n3. \`cp .env.example .env\` (Windows: \`copy .env.example .env\`) — ${opts.language === "en" ? "fill in the passwords" : "preencha as senhas"}\n4. \`npm test\` · \`npm run test:ui\` · \`npm run report\``;
    structure = "src/config  src/data  src/helpers  tests/";
    void L;
  } else if (opts.framework === "cypress") {
    files = cypressProject(plan, warnings);
    run = `1. Node.js 18+ + VS Code.\n2. \`npm install\`\n3. \`cp .env.example .env\` (Windows: \`copy .env.example .env\`)\n4. \`npm test\` (headless) · \`npm run test:open\` (${opts.language === "en" ? "interactive" : "interativo"})\n5. ${opts.language === "en" ? "Another environment: copy `.env.homolog.example` to `.env.homolog`, fill it in and run `npm run test:homolog` (same for `producao`). To adjust screen addresses or expected texts without editing the tests: `cypress/support/mapa.ts`." : "Outro ambiente: copie `.env.homolog.example` para `.env.homolog`, preencha e rode `npm run test:homolog` (idem `producao`). Para ajustar endereços de tela ou textos esperados sem mexer nos testes: `cypress/support/mapa.ts`."}`;
    structure = opts.style === "bdd" ? "cypress/e2e/*.feature  cypress/support/step_definitions" : "cypress/e2e  cypress/support" + (opts.style === "pom" ? "  cypress/pages" : "");
  } else if (opts.framework === "playwright-python") {
    files = pythonProject(plan, warnings);
    run = `1. Python 3.10+ + VS Code.\n2. \`python -m venv .venv\` and activate it (Windows: \`.venv\\Scripts\\activate\`)\n3. \`pip install -r requirements.txt\` and \`playwright install chromium\`\n4. \`cp .env.example .env\` (Windows: \`copy .env.example .env\`)\n5. \`pytest\` · \`pytest --headed\` · ${opts.language === "en" ? "evidence in" : "evidências em"} \`reports/\``;
    structure = "support/  tests/" + (opts.style === "pom" ? "  pages/" : "") + "  conftest.py";
  } else if (opts.framework === "playwright-java" || opts.framework === "selenium-java") {
    files = javaProject(plan, warnings);
    run = javaRunSteps(plan);
    structure = javaStructure(plan);
  } else {
    throw new Error(`Exportador "${opts.framework}" ainda não disponível.`);
  }

  plan.warnings.push(...warnings);
  const tree = plan.groups.map((g) => ({ path: `${g.noSession ? "sem-sessao" : g.slug}`, count: g.cases.length }));
  const migration = fit ? buildMigration(plan, fit) : null;
  if (plan.fit?.placement && (opts.framework === "playwright-java" || opts.framework === "selenium-java")) {
    // projeto do cliente: nada na raiz; apoio em autopilot/
    for (const [p, c] of javaFitFiles(plan, tree, { env: envExample(plan), result: opts.extras.report ? resultDoc(plan) : null, warnings: plan.warnings, migration: !!migration })) files.set(p, c);
  } else {
    if (opts.extras.readme) files.set("README.md", readme(plan, tree, run, structure));
    if (opts.extras.readme && input.changes && input.changes.length > 1) files.set("NOVIDADES.md", historyDoc(input.changes, opts.language));
    if (opts.extras.report && !opts.clientReady) files.set("PLATFORM-RESULT.md", resultDoc(plan));
    files.set(".env.example", envExample(plan));
  }

  if (migration) files.set(plan.fit?.placement && (opts.framework === "playwright-java" || opts.framework === "selenium-java") ? "autopilot/MIGRACAO.md" : "MIGRACAO.md", migration);
  if (opts.scriptLang === "js") files = toJavaScript(files, opts);
  for (const [p, c] of files) files.set(p, await pretty(p, c));
  return { files, warnings: [...new Set(plan.warnings)], total: plan.totalCases, tree };
}

export { API_FORMATS, ApiFormat } from "./api-export";

/** Exporta os testes de API (derivados do contrato) em um dos formatos suportados. */
export async function buildApiExport(
  input: import("./api-export").ApiExportInput,
  format: import("./api-export").ApiFormat,
  rawOptions: Partial<ExportOptions> | any = {}
): Promise<{ files: Map<string, string>; warnings: string[] }> {
  const { buildApiFiles } = await import("./api-export");
  const opts = normalizeOptions({ ...rawOptions, framework: "playwright" });
  if (input.tests.length === 0) throw new Error("Nenhum teste de API para exportar (verifique o contrato e a opção de testes que escrevem dados).");
  const r = buildApiFiles(input, format, opts);
  for (const [p, c] of r.files) r.files.set(p, await pretty(p, c));
  return r;
}
