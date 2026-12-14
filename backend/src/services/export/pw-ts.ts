import { Step } from "./ir";
import { Plan, PlannedCase, PlannedGroup, Registry, camel, pascal, parseValue } from "./plan";
import { npmVer } from "./versions";
import { responsiveTs } from "./responsive-helpers";
import { j, tsValue, perfTs, envTs, generatorsTs, tsconfig, qualityFiles, QUALITY_DEV_DEPS, qualityScripts, ciWorkflow } from "./ts-common";
import { t } from "./i18n";

/** Como um passo vira código: seletor → expressão de locator */
type LocatorFn = (selector: string, name: string) => string;

export function pwStep(plan: Plan, s: Step, loc: LocatorFn, open: (target: string, absolute: boolean, capture?: boolean) => string, warn: (m: string) => void): string[] {
  const v = (raw: string) => tsValue(parseValue(raw, plan.opts, warn));
  switch (s.k) {
    case "watchErrors":
      return ["const errors = watchErrors(page);"];
    case "goto":
      return [open(s.target, s.absolute, s.captureStatus)];
    case "click":
      return [`await ${loc(s.el.selector, s.el.name)}.click();`];
    case "fill":
      return [`await ${loc(s.el.selector, s.el.name)}.fill(${v(s.value)});`];
    case "select":
      return [`await ${loc(s.el.selector, s.el.name)}.selectOption(${v(s.value)});`];
    case "check":
      return [`await ${loc(s.el.selector, s.el.name)}.${s.checked ? "check" : "uncheck"}();`];
    case "press":
      return [`await ${loc(s.el.selector, s.el.name)}.press(${j(s.key)});`];
    case "shot":
      return [`await stepShot(${j(s.label)});`];
    case "wait":
      return [`await page.waitForTimeout(${s.ms});`];
    case "waitIdle":
      return ["await page.waitForLoadState('networkidle').catch(() => undefined);"];
    case "waitUrl":
      return [`await page.waitForURL(${s.regex});`];
    case "rememberUrl":
      return ["const urlBefore = page.url();"];
    case "expectStatusOk":
      return ["expect(response && response.status() < 400).toBeTruthy();"];
    case "expectTitleSet":
      return ["expect(await page.title()).toBeTruthy();"];
    case "expectTitle":
      return [`expect(await page.title()).toBe(${j(s.text)});`];
    case "expectUrl":
      return [`expect(page.url()).toMatch(${s.regex});`];
    case "expectUrlSame":
      return ["expect(page.url()).toBe(urlBefore);"];
    case "expectNoErrors":
      return ["expect(errors.join(' | ')).toBe('');"];
    case "expectVisible":
      return [`expect(await ${loc(s.el.selector, s.el.name)}.isVisible()).toBe(${s.visible});`];
    case "expectInvalid":
      return [`expect(await ${loc(s.el.selector, s.el.name)}.evaluate((el) => (el as HTMLInputElement).checkValidity())).toBe(false);`];
    case "a11yAudit":
      return ["const a11y = await new AxeBuilder({ page }).analyze();"];
    case "expectA11y":
      return [
        "const serious = a11y.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');",
        "expect(serious.map((v) => `${v.id} (${v.impact})`).join(' | ')).toBe('');",
      ];
    case "measurePerf":
      return ["const perf = await measurePerf(page);"];
    case "expectPerf":
      return [`expect(perf.load, 'Page load time (ms)').toBeLessThanOrEqual(${s.ms});`];
    case "responsive":
      return [`const ${s.v} = await checkResponsive(page, ${s.w}, ${s.h});`];
    case "expectResponsive":
      return [`expect([${s.vars.map((v) => "..." + v).join(", ")}].join(' | ')).toBe('');`];
    case "comment":
      return [`// ${s.text}`];
    case "raw":
      return [s.code];
  }
}

const rawLoc: LocatorFn = (sel) => `page.locator(${j(sel)}).first()`;
const rawOpen = (target: string, absolute: boolean, capture?: boolean) => {
  const url = absolute ? j(target) : target === "/" ? "BASE_URL" : `BASE_URL + ${j(target)}`;
  return `${capture ? "const response = " : ""}await page.goto(${url}, { waitUntil: 'domcontentloaded' });`;
};

function testBlock(plan: Plan, c: PlannedCase, body: string[], header: string[], lang: ReturnType<typeof t>): string {
  const multi = c.recipe.multiTab;
  const note = c.failedNote ? [`// ⚠ ${lang.failedLast}${c.failedNote !== "-" ? ": " + c.failedNote : "."}`] : [];
  const usesShot = body.some((l) => l.includes("stepShot("));
  const sig = `async ({ page${multi ? ": startPage" : ""} }${usesShot ? ", testInfo" : ""})`;
  const lines = [
    ...note,
    `test(${j(c.title)}, ${sig} => {`,
    ...(multi ? ["let page = startPage; // " + lang.multiTabNote] : []),
    ...(body.some((l) => l.includes("stepShot(")) ? ["const stepShot = makeStepShot(testInfo, () => page);"] : []),
    ...header,
    ...body,
    "});",
  ];
  return lines.join("\n");
}

function usedHelpers(code: string) {
  return {
    cred: /\bcred\(/.test(code),
    data: /\bdata\./.test(code),
    errors: /\bwatchErrors\(/.test(code),
    base: /\bBASE_URL\b/.test(code),
    axe: /\bAxeBuilder\b/.test(code),
    perf: /\bmeasurePerf\(/.test(code),
    resp: /\bcheckResponsive\(/.test(code),
  };
}

function imports(code: string, depth: string, extra: string[] = []): string {
  const u = usedHelpers(code);
  const env = [u.base && "BASE_URL", u.cred && "cred"].filter(Boolean).join(", ");
  return [
    `import { ${/\bexpect\(/.test(code) ? "test, expect" : "test"} } from '@playwright/test';`,
    env && `import { ${env} } from '${depth}src/config/env';`,
    u.data && `import { data } from '${depth}src/data/generators';`,
    /makeStepShot\(/.test(code) && "import { makeStepShot } from '" + depth + "src/helpers/steps';",
    u.errors && `import { watchErrors } from '${depth}src/helpers/errors';`,
    u.axe && "import AxeBuilder from '@axe-core/playwright';",
    u.perf && `import { measurePerf } from '${depth}src/helpers/perf';`,
    u.resp && `import { checkResponsive } from '${depth}src/helpers/responsive';`,
    ...extra,
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------- estilo simples ----------

function simpleSpec(plan: Plan, g: PlannedGroup, warnings: string[]): string {
  const lang = t(plan.opts.language);
  const blocks = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const body = c.recipe.steps.flatMap((s) => pwStep(plan, s, rawLoc, rawOpen, warn));
    return testBlock(plan, c, body, [], lang);
  });
  const code = blocks.join("\n\n");
  return `${imports(code, "../../")}\n\ntest.describe(${j(g.name)}, () => {\n${code}\n});\n`;
}

// ---------- Page Object Model ----------

function pomFiles(plan: Plan, g: PlannedGroup, warnings: string[]): { page: string; spec: string; className: string } {
  const lang = t(plan.opts.language);
  const className = pascal(g.slug) + "Page";
  const reg = new Registry(camel);
  const varName = camel(g.slug) + "Page";
  for (const c of g.cases) if (!c.recipe.multiTab) for (const s of c.recipe.steps) if ("el" in s) reg.nameFor(s.el.selector, s.el.name);

  const blocks = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const pom = !c.recipe.multiTab; // com troca de aba o objeto de página ficaria com a aba errada
    const loc: LocatorFn = pom ? (sel) => `${varName}.${reg.nameFor(sel, "")}` : rawLoc;
    const open = pom
      ? (target: string, absolute: boolean, capture?: boolean) => `${capture ? "const response = " : ""}await ${varName}.open(${j(target)}${absolute ? ", true" : ""});`
      : rawOpen;
    const body = c.recipe.steps.flatMap((s) => pwStep(plan, s, loc, open, warn));
    return testBlock(plan, c, body, pom ? [`const ${varName} = new ${className}(page);`] : [], lang);
  });
  const code = blocks.join("\n\n");
  const spec = `${imports(code, "../../", [`import { ${className} } from '../../src/pages/${g.slug}.page';`])}\n\ntest.describe(${j(g.name)}, () => {\n${code}\n});\n`;

  const getters = reg
    .entries()
    .map(([name, sel]) => `  /** ${sel.replace(/\*\//g, "")} */\n  get ${name}(): Locator {\n    return this.page.locator(${j(sel)}).first();\n  }`)
    .join("\n\n");
  const page = `import type { ${getters ? "Locator, " : ""}Page } from '@playwright/test';
import { BASE_URL } from '../config/env';

/** ${lang.pomDoc(g.name)} */
export class ${className} {
  constructor(private readonly page: Page) {}

  open(path: string, absolute = false) {
    return this.page.goto(absolute ? path : BASE_URL + (path === '/' ? '' : path), {
      waitUntil: 'domcontentloaded',
    });
  }
${getters ? "\n" + getters + "\n" : ""}}
`;
  return { page, spec, className };
}

// ---------- arquivos comuns do projeto Playwright ----------

export function playwrightProject(plan: Plan, warnings: string[]): Map<string, string> {
  const o = plan.opts;
  const lang = t(o.language);
  const files = new Map<string, string>();
  const e = plan.env;

  for (const g of plan.groups) {
    const dir = g.noSession ? "sem-sessao" : g.slug;
    if (o.style === "pom") {
      const r = pomFiles(plan, g, warnings);
      files.set(`src/pages/${g.slug}.page.ts`, r.page);
      files.set(`tests/${dir}/${g.slug}.spec.ts`, r.spec);
    } else {
      files.set(`tests/${dir}/${g.slug}.spec.ts`, simpleSpec(plan, g, warnings));
    }
  }

  const hasNoSession = plan.groups.some((g) => g.noSession);
  files.set("src/config/env.ts", envTs(plan));
  files.set("src/data/generators.ts", generatorsTs());
  files.set(
    "src/helpers/steps.ts",
    `import type { Page, TestInfo } from '@playwright/test';

/** ${lang.stepShotDoc} */
export function makeStepShot(testInfo: TestInfo, getPage: () => Page) {
  return async (label: string): Promise<void> => {
    try {
      const body = await getPage().screenshot({ fullPage: true });
      await testInfo.attach(label, { body, contentType: 'image/png' });
    } catch {
      // ${lang.stepShotSkip}
    }
  };
}
`
  );
  files.set(
    "src/helpers/errors.ts",
    `import type { Page } from '@playwright/test';

/** ${lang.errorsDoc} */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('JS error: ' + e.message));
  page.on('response', (r) => {
    if (
      r.status() >= 500 || (r.status() >= 400 && r.status() !== 401 && r.status() !== 403 && ['xhr', 'fetch'].includes(r.request().resourceType()))
    )
      errors.push('HTTP ' + r.status() + ' at ' + r.url());
  });
  return errors;
}
`
  );
  files.set("src/helpers/perf.ts", perfTs("@playwright/test"));
  if (plan.uses.responsive) files.set("src/helpers/responsive.ts", responsiveTs("@playwright/test"));
  files.set(
    "tests/auth.setup.ts",
    `import { test as setup } from '@playwright/test';
import fs from 'fs';
import { DEFAULT_PROFILE, LOGIN_URL, cred } from '../src/config/env';

const STORAGE = '.auth/user.json';

/**
 * ${lang.authDoc}
 */
setup('sign in', async ({ page }) => {
  fs.mkdirSync('.auth', { recursive: true });
  let username = '';
  let password = '';
  try {
    username = cred(DEFAULT_PROFILE, 'username');
    password = cred(DEFAULT_PROFILE, 'password');
  } catch {
    // ${lang.authNoCreds}
    fs.writeFileSync(STORAGE, JSON.stringify({ cookies: [], origins: [] }));
    return;
  }
  await page.goto(LOGIN_URL);
  const passwordField = page.locator('input[type="password"]').first();
  const usernameField = page
    .locator('input:not([type]), input[type="text"], input[type="email"], input[type="tel"]')
    .first();
  await usernameField.fill(username);
  await passwordField.fill(password);
  await passwordField.press('Enter');
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.context().storageState({ path: STORAGE });
});
`
  );

  const ev = o.extras.evidence;
  files.set(
    "playwright.config.ts",
    `import { defineConfig, devices } from '@playwright/test';
import 'dotenv/config';

const viewport = { width: 1920, height: 1080 };

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 2 : 1, // ${lang.retriesNote}
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL || ${j(plan.baseUrl)},
    actionTimeout: 15_000,
    video: ${ev ? "'on'" : "'retain-on-failure'"},
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\\.setup\\.ts/ },
    {
      name: 'authenticated',
      testIgnore: [/auth\\.setup\\.ts/, /sem-sessao\\//],
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport, storageState: '.auth/user.json' },
    },
${
  hasNoSession
    ? `    {
      name: 'no-session',
      testMatch: /sem-sessao\\/.*\\.spec\\.ts/,
      use: { ...devices['Desktop Chrome'], viewport },
    },
`
    : ""
}  ],
});
`
  );

  const scripts: Record<string, string> = {
    test: "playwright test",
    "test:headed": "playwright test --headed",
    "test:ui": "playwright test --ui",
    "test:debug": "playwright test --debug",
    report: "playwright show-report",
    "browsers:install": "playwright install chromium",
    ...(o.quality ? qualityScripts() : {}),
  };
  files.set(
    "package.json",
    JSON.stringify(
      {
        name: `${plan.name}-tests`,
        version: "1.0.0",
        private: true,
        description: lang.pkgDescription(plan.input.projectName),
        scripts,
        devDependencies: {
          "@playwright/test": npmVer("playwright-ts"),
          "@types/node": "^20.14.0",
          dotenv: "^16.4.5",
          typescript: npmVer("typescript"),
          ...(plan.uses.a11y ? { "@axe-core/playwright": "^4.10.0" } : {}),
          ...(o.quality ? QUALITY_DEV_DEPS : {}),
        },
      },
      null,
      2
    ) + "\n"
  );
  files.set("tsconfig.json", tsconfig(plan, ["src", "tests", "playwright.config.ts"]));
  for (const [k, v] of qualityFiles(plan, ["node_modules", "playwright-report", "test-results", ".auth"])) files.set(k, v);
  files.set(".gitignore", "node_modules/\n.env\n.auth/\ntest-results/\nplaywright-report/\n");

  if (o.extras.ci) {
    files.set(
      ".github/workflows/tests.yml",
      ciWorkflow(plan, {
        setup: ["- uses: actions/setup-node@v4", "  with: { node-version: 20 }", "- run: npm ci || npm install", "- run: npx playwright install --with-deps chromium"],
        run: "npx playwright test",
        artifact: "playwright-report",
      })
    );
  }
  void e;
  return files;
}
