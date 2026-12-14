import { Step } from "./ir";
import { npmVer } from "./versions";
import { ALL_GEN_NAMES } from "../br-docs";
import { docMapEntries } from "./doc-gens";
import { Plan, PlannedCase, PlannedGroup, parseValue, Val } from "./plan";
import { j, perfTs, envTs, generatorsTs, tsconfig, qualityFiles, QUALITY_DEV_DEPS, qualityScripts, ciWorkflow } from "./ts-common";
import { gherkin, t } from "./i18n";

type G = ReturnType<typeof gherkin>;
type Kind = "given" | "when" | "then";

/** Valor → texto Gherkin: variáveis viram ${...}; aspas são escapadas. */
function gherkinValue(v: Val): string {
  if (v.t === "lit") return v.s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
  if (v.t === "cred") return `\${credential:${v.profile}.${v.field === "usuario" ? "username" : "password"}}`;
  if ((ALL_GEN_NAMES as readonly string[]).includes(v.name)) return `\${${v.name}}`;
  return `\${${{ cpf: "cpf", cnpj: "cnpj", email: "unique_email", user: "unique_user", timestamp: "timestamp" }[v.name as "cpf" | "cnpj" | "email" | "user" | "timestamp"]}}`;
}

const clean = (s: string) => s.replace(/"/g, "'").replace(/\s+/g, " ").trim();

/** Nomes legíveis e únicos por módulo (nome → seletor). */
class HumanRegistry {
  private bySel = new Map<string, string>();
  private byName = new Map<string, string>();
  nameFor(selector: string, hint: string): string {
    const known = this.bySel.get(selector);
    if (known) return known;
    const base = clean(hint) || "element";
    let n = base;
    for (let i = 2; this.byName.has(n); i++) n = `${base} (${i})`;
    this.bySel.set(selector, n);
    this.byName.set(n, selector);
    return n;
  }
  entries(): [string, string][] {
    return [...this.byName.entries()];
  }
}

function lineFor(plan: Plan, s: Step, g: G, reg: HumanRegistry, warn: (m: string) => void): { kind: Kind; text: string } | null {
  const val = (raw: string) => gherkinValue(parseValue(raw, plan.opts, warn));
  const el = (x: { selector: string; name: string }) => reg.nameFor(x.selector, x.name);
  switch (s.k) {
    case "watchErrors":
    case "shot":
      return null; // o hook Before já observa erros; as evidências são anexadas automaticamente
    case "goto":
      return { kind: "given", text: g.goto(s.absolute ? s.target : s.target) };
    case "click":
      return { kind: "when", text: g.click(el(s.el)) };
    case "fill":
      return { kind: "when", text: g.fill(el(s.el), val(s.value)) };
    case "select":
      return { kind: "when", text: g.select(el(s.el), val(s.value)) };
    case "check":
      return { kind: "when", text: s.checked ? g.check(el(s.el)) : g.uncheck(el(s.el)) };
    case "press":
      return { kind: "when", text: g.press(s.key, el(s.el)) };
    case "wait":
      return { kind: "when", text: g.wait(s.ms) };
    case "waitIdle":
      return { kind: "when", text: g.idle };
    case "waitUrl":
      return { kind: "when", text: g.waitUrl(s.regex.replace(/"/g, '\\"')) };
    case "rememberUrl":
      return { kind: "given", text: g.remember };
    case "expectStatusOk":
      return { kind: "then", text: g.statusOk };
    case "expectTitleSet":
      return { kind: "then", text: g.titleSet };
    case "expectTitle":
      return { kind: "then", text: g.title(s.text.replace(/"/g, '\\"')) };
    case "expectUrl":
      return { kind: "then", text: g.urlMatches(s.regex.replace(/"/g, '\\"')) };
    case "expectUrlSame":
      return { kind: "then", text: g.urlSame };
    case "expectNoErrors":
      return { kind: "then", text: g.noErrors };
    case "expectVisible":
      return { kind: "then", text: s.visible ? g.visible(el(s.el)) : g.notVisible(el(s.el)) };
    case "expectInvalid":
      return { kind: "then", text: g.invalid(el(s.el)) };
    case "a11yAudit":
    case "measurePerf":
      return null;
    case "expectA11y":
      return { kind: "then", text: g.a11y };
    case "expectPerf":
      return { kind: "then", text: g.perf(s.ms) };
    default:
      return null;
  }
}

const tagOf = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");

function scenario(plan: Plan, c: PlannedCase, g: G, reg: HumanRegistry, warnings: string[], extra: { noSession?: boolean; forceSkip?: boolean; lower?: (steps: Step[]) => Step[] } = {}): string {
  const L = t(plan.opts.language);
  const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
  const steps = extra.lower ? extra.lower(c.recipe.steps) : c.recipe.steps;
  const isMarker = (s: Step) => s.k === "raw" && s.code.startsWith("@@");
  const skip = steps.some((s) => s.k === "raw" && !isMarker(s)) || !!extra.forceSkip;
  const tags = [...c.tags.map(tagOf).filter(Boolean), ...(extra.noSession ? ["sem-login"] : []), ...(skip ? ["skip"] : []), ...(c.failedNote ? ["failed-on-platform"] : [])];
  const out: string[] = [];
  if (tags.length) out.push("  " + [...new Set(tags)].map((x) => "@" + x).join(" "));
  out.push(`  ${g.scenario}: ${clean(c.title)}`);
  if (c.failedNote) out.push(`    # ⚠ ${L.failedLast}${c.failedNote !== "-" ? ": " + clean(c.failedNote) : "."}`);
  let prev: Kind | null = null;
  for (const s of steps) {
    if (s.k === "raw" && s.code.startsWith("@@")) {
      // trechos conhecidos da plataforma (texto quebrado, login negado) que viram frases próprias
      let phrase: string | null = null;
      if (s.code === "@@smell-assert") phrase = g.smell;
      if (s.code.startsWith("@@denied:")) {
        const d = JSON.parse(s.code.slice(9)) as { sel: string; path: string };
        const n = reg.nameFor(d.sel, "");
        phrase = d.path ? g.deniedAt(d.path.replace(/"/g, '\\"'), n) : g.denied(n);
      }
      if (phrase) {
        out.push(`    ${prev === "then" ? g.and : g.then} ${phrase}`);
        prev = "then";
      }
      continue;
    }
    if (s.k === "raw") {
      warn(`${g.todo}: ${s.code.slice(0, 80)}`);
      out.push(`    # ${g.todo}: ${s.code.replace(/\s+/g, " ").slice(0, 100)}`);
      continue;
    }
    const line = lineFor(plan, s, g, reg, warn);
    if (!line) continue;
    const word = prev === line.kind ? g.and : { given: g.given, when: g.when, then: g.then }[line.kind];
    // "Dado que" + frase: o português pede "Dado que acesso…"; "Quando clico…"
    out.push(`    ${word} ${line.text}`);
    prev = line.kind;
  }
  if (skip) out.push(`    # ${L.skippedNote}`);
  return out.join("\n");
}

export function pattern(fn: (...a: any[]) => string, n: number, intAt = -1): string {
  const args = Array.from({ length: n }, (_, i) => (i === intAt ? 987654 : `§${i + 1}`));
  let text = fn(...args);
  text = text.replace(/"§\d"/g, "{string}").replace("987654", "{int}");
  return text;
}

/** Cenários Gherkin + elementos nomeados por módulo (usado por TS, Cypress e Java). */
export function gherkinModel(
  plan: Plan,
  warnings: string[],
  forceSkip: (c: PlannedCase) => boolean = () => false,
  lower?: (steps: Step[]) => Step[]
): { features: Map<string, string>; locators: Map<string, [string, string][]> } {
  const g = gherkin(plan.opts.language);
  const features = new Map<string, string>();
  const locators = new Map<string, [string, string][]>();
  for (const grp of plan.groups) {
    const reg = new HumanRegistry();
    const scenarios = grp.cases.map((c) => scenario(plan, c, g, reg, warnings, { noSession: grp.noSession, forceSkip: forceSkip(c), lower }));
    features.set(grp.slug, `# language: ${g.code}\n${g.feature}: ${clean(grp.name)}\n\n${scenarios.join("\n\n")}\n`);
    locators.set(grp.slug, reg.entries());
  }
  return { features, locators };
}

/** .feature + seletores nomeados (iguais para Playwright e Cypress). */
export function gherkinArtifacts(plan: Plan, warnings: string[]): Map<string, string> {
  const L = t(plan.opts.language);
  const files = new Map<string, string>();
  const locatorFiles: string[] = [];
  const model = gherkinModel(plan, warnings);
  for (const grp of plan.groups) {
    files.set(`features/${grp.slug}.feature`, model.features.get(grp.slug)!);
    const entries = model.locators
      .get(grp.slug)!
      .map(([name, sel]) => `  ${j(name)}: ${j(sel)},`)
      .join("\n");
    files.set(`src/locators/${grp.slug}.ts`, `/** ${L.pomDoc(grp.name)} */\nexport const ${grp.slug.replace(/[^a-z0-9_]/g, "_")}: Record<string, string> = {\n${entries}\n};\n`);
    locatorFiles.push(grp.slug);
  }
  files.set(
    "src/locators/index.ts",
    `${locatorFiles.map((s) => `import { ${s} } from './${s}';`).join("\n")}\n\n/** feature file name → named selectors */\nexport const locators: Record<string, Record<string, string>> = {\n${locatorFiles.map((s) => `  ${s},`).join("\n")}\n};\n`
  );

  return files;
}

export function bddProject(plan: Plan, warnings: string[]): Map<string, string> {
  const o = plan.opts;
  const L = t(o.language);
  const g = gherkin(o.language);
  const files = gherkinArtifacts(plan, warnings);

  files.set("src/config/env.ts", envTs(plan));
  files.set("src/data/generators.ts", generatorsTs());
  files.set("src/helpers/perf.ts", perfTs("playwright"));

  files.set(
    "features/support/world.ts",
    `import { IWorldOptions, World, setWorldConstructor } from '@cucumber/cucumber';
import type { BrowserContext, Page, Response } from 'playwright';
import { BASE_URL, cred } from '../../src/config/env';
import { data } from '../../src/data/generators';
import { locators } from '../../src/locators';

export class AppWorld extends World {
  context!: BrowserContext;
  page!: Page;
  scope = '';
  errors: string[] = [];
  lastResponse: Response | null = null;
  rememberedUrl = '';

  constructor(options: IWorldOptions) {
    super(options);
  }

  /** Resolves a named element of the current feature (src/locators/<feature>.ts). */
  locate(name: string) {
    const selector = locators[this.scope]?.[name];
    if (!selector) throw new Error(\`Element "\${name}" is not mapped for "\${this.scope}"\`);
    return this.page.locator(selector).first();
  }

  /** Replaces \${cpf}, \${unique_email}, \${credential:admin.password}… in step values. */
  value(raw: string): string {
    const m = raw.match(/^\\\$\\{(.+)\\}$/);
    if (!m) return raw;
    const key = m[1];
    const generated: Record<string, () => string> = {
      cpf: data.cpf,
      cnpj: data.cnpj,
${docMapEntries('      ')}
      unique_email: data.uniqueEmail,
      unique_user: data.uniqueUser,
      timestamp: () => String(Date.now()),
    };
    if (generated[key]) return generated[key]();
    const c = key.match(/^credential:([a-z0-9_]+)\\.(username|password)$/);
    if (c) return cred(c[1], c[2] as 'username' | 'password');
    throw new Error(\`Unknown variable: \${raw}\`);
  }

  url(path: string): string {
    return /^https?:/.test(path) ? path : BASE_URL + (path === '/' ? '' : path);
  }
}

setWorldConstructor(AppWorld);
`
  );

  files.set(
    "features/support/hooks.ts",
    `import { After, AfterAll, AfterStep, Before, BeforeAll, ITestCaseHookParameter, Status } from '@cucumber/cucumber';
import { Browser, chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { DEFAULT_PROFILE, LOGIN_URL, cred } from '../../src/config/env';
import type { AppWorld } from './world';

let browser: Browser;
let storage: Awaited<ReturnType<import('playwright').BrowserContext['storageState']>> | undefined;

BeforeAll(async function () {
  browser = await chromium.launch();
  // ${L.authDoc}
  try {
    const username = cred(DEFAULT_PROFILE, 'username');
    const password = cred(DEFAULT_PROFILE, 'password');
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(LOGIN_URL);
    await page.locator('input:not([type]), input[type="text"], input[type="email"], input[type="tel"]').first().fill(username);
    const field = page.locator('input[type="password"]').first();
    await field.fill(password);
    await field.press('Enter');
    await page.waitForLoadState('networkidle').catch(() => undefined);
    storage = await context.storageState();
    await context.close();
  } catch {
    // ${L.authNoCreds}
  }
});

AfterAll(async function () {
  await browser?.close();
});

Before(async function (this: AppWorld, scenario: ITestCaseHookParameter) {
  const noSession = scenario.pickle.tags.some((tag) => tag.name === '@sem-login');
  this.scope = path.basename(scenario.pickle.uri, '.feature');
  this.context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    storageState: noSession ? undefined : storage,
${o.extras.evidence ? "    recordVideo: { dir: 'reports/videos' },\n" : ""}  });
  this.page = await this.context.newPage();
  this.errors = [];
  this.page.on('pageerror', (e) => this.errors.push('JS error: ' + e.message));
  this.page.on('response', (r) => {
    if (
      r.status() >= 500 || (r.status() >= 400 && r.status() !== 401 && r.status() !== 403 && ['xhr', 'fetch'].includes(r.request().resourceType()))
    )
      this.errors.push('HTTP ' + r.status() + ' at ' + r.url());
  });
});

${
  o.extras.evidence
    ? `AfterStep(async function (this: AppWorld) {
  try {
    this.attach(await this.page.screenshot({ fullPage: true }), 'image/png');
  } catch {
    // page navigating/closed: skip
  }
});

`
    : ""
}After(async function (this: AppWorld, scenario: ITestCaseHookParameter) {
  if (scenario.result?.status === Status.FAILED) {
    fs.mkdirSync('reports', { recursive: true });
  }
  await this.context.close();
});
`
  );

  const stepSrc = (kind: "Given" | "When" | "Then", pat: string, args: string, body: string) =>
    `${kind}(${j(pat)}, async function (this: AppWorld${args}) {\n  ${body}\n});`;
  const steps = [
    stepSrc("Given", pattern(g.goto, 1), ", path: string", "this.lastResponse = await this.page.goto(this.url(path), { waitUntil: 'domcontentloaded' });"),
    stepSrc("When", pattern(g.click, 1), ", name: string", "await this.locate(name).click();"),
    stepSrc("When", pattern(g.fill, 2), ", name: string, raw: string", "await this.locate(name).fill(this.value(raw));"),
    stepSrc("When", pattern(g.select, 2), ", value: string, name: string", "await this.locate(name).selectOption(this.value(value));"),
    stepSrc("When", pattern(g.check, 1), ", name: string", "await this.locate(name).check();"),
    stepSrc("When", pattern(g.uncheck, 1), ", name: string", "await this.locate(name).uncheck();"),
    stepSrc("When", pattern(g.press, 2), ", key: string, name: string", "await this.locate(name).press(key);"),
    stepSrc("When", pattern(g.wait, 1, 0), ", ms: number", "await this.page.waitForTimeout(ms);"),
    stepSrc("When", g.idle, "", "await this.page.waitForLoadState('networkidle').catch(() => undefined);"),
    stepSrc("When", pattern(g.waitUrl, 1), ", regex: string", "await this.page.waitForURL(new RegExp(regex.replace(/^\\/|\\/[a-z]*$/g, '')));"),
    stepSrc("Given", g.remember, "", "this.rememberedUrl = this.page.url();"),
    stepSrc("Then", g.statusOk, "", "expect(this.lastResponse && this.lastResponse.status() < 400).toBeTruthy();"),
    stepSrc("Then", g.titleSet, "", "expect(await this.page.title()).toBeTruthy();"),
    stepSrc("Then", pattern(g.title, 1), ", title: string", "expect(await this.page.title()).toBe(title);"),
    stepSrc("Then", pattern(g.urlMatches, 1), ", regex: string", "expect(this.page.url()).toMatch(new RegExp(regex.replace(/^\\/|\\/[a-z]*$/g, '')));"),
    stepSrc("Then", g.urlSame, "", "expect(this.page.url()).toBe(this.rememberedUrl);"),
    stepSrc("Then", g.noErrors, "", "expect(this.errors.join(' | ')).toBe('');"),
    stepSrc("Then", pattern(g.visible, 1), ", name: string", "expect(await this.locate(name).isVisible()).toBe(true);"),
    stepSrc("Then", pattern(g.notVisible, 1), ", name: string", "expect(await this.locate(name).isVisible()).toBe(false);"),
    stepSrc("Then", g.a11y, "", "const results = await new AxeBuilder({ page: this.page }).analyze();\n  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');\n  expect(serious.map((v) => `${v.id} (${v.impact})`).join(' | ')).toBe('');"),
    stepSrc("Then", pattern(g.perf, 1, 0), ", ms: number", "const perf = await measurePerf(this.page);\n  expect(perf.load).toBeLessThanOrEqual(ms);"),
    stepSrc("Then", pattern(g.invalid, 1), ", name: string", "expect(await this.locate(name).evaluate((el) => (el as HTMLInputElement).checkValidity())).toBe(false);"),
  ];
  files.set(
    "features/steps/common.steps.ts",
    `import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { measurePerf } from '../../src/helpers/perf';
import type { AppWorld } from '../support/world';

/** ${o.language === "en" ? "Reusable steps: the scenarios in .feature files only combine these sentences." : "Passos reutilizáveis: os cenários dos arquivos .feature só combinam estas frases."} */

${steps.join("\n\n")}
`
  );

  files.set(
    "cucumber.cjs",
    `module.exports = {
  default: {
    requireModule: ['ts-node/register'],
    require: ['features/**/*.ts'],
    paths: ['features/**/*.feature'],
    tags: 'not @skip',
    format: ['progress-bar', 'html:reports/cucumber.html'],
    publishQuiet: true,
  },
};
`
  );

  const scripts: Record<string, string> = {
    test: "cucumber-js",
    "test:dry": "cucumber-js --dry-run",
    "browsers:install": "playwright install chromium",
    ...(o.quality ? qualityScripts() : {}),
  };
  files.set(
    "package.json",
    JSON.stringify(
      {
        name: `${plan.name}-bdd`,
        version: "1.0.0",
        private: true,
        description: L.pkgDescription(plan.input.projectName),
        scripts,
        devDependencies: {
          "@cucumber/cucumber": npmVer("cucumber-js"),
          "@playwright/test": npmVer("playwright-ts"),
          "@types/node": "^20.14.0",
          dotenv: "^16.4.5",
          playwright: npmVer("playwright-ts"),
          "@axe-core/playwright": "^4.10.0",
          "ts-node": "^10.9.2",
          typescript: npmVer("typescript"),
          ...(o.quality ? QUALITY_DEV_DEPS : {}),
        },
      },
      null,
      2
    ) + "\n"
  );
  files.set("tsconfig.json", tsconfig(plan, ["src", "features"]));
  for (const [k, v] of qualityFiles(plan, ["node_modules", "reports", "*.cjs"])) files.set(k, v);
  files.set(".gitignore", "node_modules/\n.env\nreports/\n");
  if (o.extras.ci) {
    files.set(
      ".github/workflows/tests.yml",
      ciWorkflow(plan, {
        setup: ["- uses: actions/setup-node@v4", "  with: { node-version: 20 }", "- run: npm ci || npm install", "- run: npx playwright install --with-deps chromium"],
        run: "npm test",
        artifact: "reports",
      })
    );
  }
  return files;
}
export type { PlannedGroup };
