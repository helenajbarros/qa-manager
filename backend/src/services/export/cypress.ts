import { responsiveCypressTs } from "./responsive-helpers";
import { npmVer } from "./versions";
import { Step, CyLift, isPlaywrightOnly } from "./ir";
import { docMapEntries } from "./doc-gens";
import { Plan, PlannedCase, PlannedGroup, Registry, camel, pascal, parseValue } from "./plan";
import { j, tsValue, envTs, generatorsTs, tsconfig, qualityFiles, QUALITY_DEV_DEPS, qualityScripts, ciWorkflow } from "./ts-common";
import { gherkin, t } from "./i18n";
import { gherkinArtifacts, pattern } from "./bdd-ts";
import { TABLE_PROBE_SRC } from "../table-probe";

type LocFn = (selector: string, name: string) => string;

const KEYS: Record<string, string> = {
  Enter: "{enter}", Tab: "{tab}", Escape: "{esc}", Backspace: "{backspace}", Delete: "{del}",
  ArrowDown: "{downArrow}", ArrowUp: "{upArrow}", ArrowLeft: "{leftArrow}", ArrowRight: "{rightArrow}", " ": " ",
};

/** true quando o passo não tem equivalente direto no Cypress. */
export function cyUnsupported(s: Step): string | null {
  if (s.k === "raw") return s.cy ? null : `código sem equivalente: ${s.code.slice(0, 80)}`;
  if (s.k === "press" && !(s.key in KEYS)) return `tecla "${s.key}" sem mapeamento`;
  if (s.k === "expectVisible" && !s.visible && "el" in s && isPlaywrightOnly(s.el.selector)) return "verificação de ausência com seletor role=/text=";
  return null;
}

export function cyStep(plan: Plan, s: Step, loc: LocFn, open: (target: string, absolute: boolean) => string, warn: (m: string) => void): string[] {
  const v = (raw: string) => tsValue(parseValue(raw, plan.opts, warn));
  switch (s.k) {
    case "watchErrors":
      return ["const errors = watchErrors();"];
    case "goto":
      return [open(s.target, s.absolute)];
    case "click":
      return [`${loc(s.el.selector, s.el.name)}.click();`];
    case "fill": {
      const val = v(s.value);
      return [val === '""' ? `${loc(s.el.selector, s.el.name)}.clear();` : `${loc(s.el.selector, s.el.name)}.clear().type(${val}, { parseSpecialCharSequences: false });`];
    }
    case "select":
      return [`${loc(s.el.selector, s.el.name)}.select(${v(s.value)});`];
    case "check":
      return [`${loc(s.el.selector, s.el.name)}.${s.checked ? "check" : "uncheck"}();`];
    case "press":
      return [`${loc(s.el.selector, s.el.name)}.type(${j(KEYS[s.key] ?? s.key)});`];
    case "shot":
      return [`cy.screenshot(${j(s.label.replace(/[\\/:*?"<>|]+/g, "-"))});`];
    case "wait":
      return [`cy.wait(${s.ms});`];
    case "waitIdle":
      return ["cy.document().its('readyState').should('eq', 'complete');"];
    case "waitUrl":
      return [`cy.url().should('match', ${s.regex});`];
    case "rememberUrl":
      return ["let urlBefore = '';", "cy.url().then((u) => {", "  urlBefore = u;", "});"];
    case "expectStatusOk":
      return ["// cy.visit() already fails the test when the response is HTTP >= 400"];
    case "expectTitleSet":
      return ["cy.title().should('not.be.empty');"];
    case "expectTitle":
      return [`cy.title().should('eq', ${j(s.text)});`];
    case "expectUrl":
      return [`cy.url().should('match', ${s.regex});`];
    case "expectUrlSame":
      return ["cy.url().then((u) => {", "  expect(u).to.eq(urlBefore);", "});"];
    case "expectNoErrors":
      return ["cy.then(() => {", "  expect(errors.join(' | ')).to.eq('');", "});"];
    case "expectVisible":
      return s.visible
        ? [`${loc(s.el.selector, s.el.name)}.should('be.visible');`]
        : [`expectNotVisible(${j(s.el.selector)});`];
    case "expectInvalid":
      return [`${loc(s.el.selector, s.el.name)}.then(($el) => {`, "  expect(($el[0] as HTMLInputElement).checkValidity()).to.eq(false);", "});"];
    case "a11yAudit":
      return ["cy.injectAxe();"];
    case "expectA11y":
      return ["cy.checkA11y(undefined, { includedImpacts: ['serious', 'critical'] });"];
    case "measurePerf":
      return [];
    case "expectPerf":
      return [`expectLoadWithin(${s.ms});`];
    case "responsive":
      return [`const ${s.v}: string[] = [];`, `checkResponsive(${s.w}, ${s.h}).then((r) => {`, `  ${s.v}.push(...r);`, "});"];
    case "expectResponsive":
      return ["cy.then(() => {", `  expect([${s.vars.map((v) => "..." + v).join(", ")}].join(' | ')).to.eq('');`, "});"];
    case "comment":
      return [`// ${s.text}`];
    case "raw":
      return s.cy ? cyLift(s.cy, v) : [`// TODO (no Cypress equivalent): ${s.code.replace(/\s+/g, " ")}`];
  }
}

/** Reescreve em Cypress os passos do robô que não são "um clique/um preenchimento" (ver support/robot.ts). */
function cyLift(l: CyLift, v: (raw: string) => string): string[] {
  switch (l.t) {
    case "fillLabel": {
      const val = v(l.value);
      return [val === '""' ? `byLabel(${j(l.label)}).clear();` : `byLabel(${j(l.label)}).clear().type(${val}, { parseSpecialCharSequences: false });`];
    }
    case "modal":
      return [`expectModalOpen(${j(l.msg)});`];
    case "textVisible":
      return [`expectTextVisible(${j(l.src)}, ${j(l.msg)});`];
    case "textAbsent":
      return [`expectTextAbsent(${j(l.src)}, ${j(l.msg)});`];
    case "confirm":
      return ["clickConfirm();"];
    case "noErrors":
      return ["cy.then(() => {", `  expect(errors.join(' | '), ${j(l.msg)}).to.eq('');`, "});"];
    case "urlMatch":
      return ["cy.url().then((u) => {", `  expect(u, ${j(l.msg)}).to.match(${l.regex});`, "});"];
    case "smellsStart":
      return ["cy.get('body').then(($body) => {", "  const text = ($body[0] as HTMLElement).innerText;", "  const found: string[] = [];"];
    case "smell":
      return [`  if (${l.re}.test(text)) found.push(${j(l.msg)});`];
    case "smellsEnd":
      return ["  expect(found.join(' | ')).to.eq('');", "});"];
    case "table":
      return ["expectTableOk();"];
    case "titleContains":
      return [`cy.title().should('contain', ${j(l.text)});`];
    case "denied":
      return [
        "cy.get('body').then(($body) => {",
        "  const denied =",
        `    $body.find(${j(l.field)}).filter(':visible').length > 0 ||`,
        ...(l.url ? [`    $body[0].ownerDocument.location.href.includes(${j(l.url)}) ||`] : []),
        `    $body.find(${j(l.alert)}).length > 0;`,
        "  expect(denied, 'O sistema deveria negar o acesso (campo de senha continua ou há mensagem de erro)').to.eq(true);",
        "});",
      ];
    case "comment":
      return [`// ${l.text}`];
    case "skip":
      return [];
  }
}

const directLoc: LocFn = (sel) => `$el(${j(sel)})`;
const directOpen = (target: string, absolute: boolean) => `cy.visit(${absolute ? j(target) : `tela(${j(target)})`});`;

function itBlock(plan: Plan, c: PlannedCase, body: string[], pre: string[], lang: ReturnType<typeof t>, warnings: string[]): string {
  const unsup = c.recipe.steps.map(cyUnsupported).filter(Boolean) as string[];
  const skip = unsup.length > 0 || c.recipe.multiTab;
  if (skip) warnings.push(`"${c.title}": ${lang.skippedNote} (${(unsup[0] || "multi-tab").slice(0, 80)}).`);
  const note = c.failedNote ? [`// ⚠ ${lang.failedLast}${c.failedNote !== "-" ? ": " + c.failedNote : "."}`] : [];
  return [
    ...note,
    ...(skip ? [`// ${lang.skippedNote}`] : []),
    `${skip ? "it.skip" : "it"}(${j(c.title)}, () => {`,
    ...pre,
    ...body,
    "});",
  ].join("\n");
}

function importsFor(code: string, depth: string, extra: string[] = []): string {
  const lines: string[] = [];
  if (/\$el\(/.test(code)) lines.push(`import { $el } from '${depth}support/locators';`);
  if (/expectNotVisible\(/.test(code)) lines.push(`import { expectNotVisible } from '${depth}support/locators';`);
  if (/\bcred\(/.test(code)) lines.push(`import { cred } from '${depth}support/env';`);
  if (/\bdata\./.test(code)) lines.push(`import { data } from '${depth}support/generators';`);
  if (/watchErrors\(/.test(code)) lines.push(`import { watchErrors } from '${depth}support/errors';`);
  if (/checkResponsive\(/.test(code)) lines.push(`import { checkResponsive } from '${depth}support/responsive';`);
  if (/expectLoadWithin\(/.test(code)) lines.push(`import { expectLoadWithin } from '${depth}support/perf';`);
  if (/\btela\(/.test(code)) lines.push(`import { tela } from '${depth}support/mapa';`);
  const robot = ["byLabel", "expectModalOpen", "expectTextVisible", "expectTextAbsent", "clickConfirm", "expectTableOk"].filter((n) => new RegExp(`\\b${n}\\(`).test(code));
  if (robot.length) lines.push(`import { ${robot.join(", ")} } from '${depth}support/robot';`);
  return [...lines, ...extra].join("\n");
}

function simpleSpec(plan: Plan, g: PlannedGroup, warnings: string[]): string {
  const lang = t(plan.opts.language);
  const blocks = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const body = c.recipe.steps.flatMap((s) => cyStep(plan, s, directLoc, directOpen, warn));
    return itBlock(plan, c, body, [], lang, warnings);
  });
  const code = blocks.join("\n\n");
  const auth = g.noSession ? "" : "beforeEach(() => {\n  signIn();\n});\n\n";
  const imp = importsFor(code, "../../", g.noSession ? [] : ["import { signIn } from '../../support/session';"]);
  return `${imp}\n\ndescribe(${j(g.name)}, () => {\n${auth}${code}\n});\n`;
}

function pomSpec(plan: Plan, g: PlannedGroup, warnings: string[]): { page: string; spec: string } {
  const lang = t(plan.opts.language);
  const className = pascal(g.slug) + "Page";
  const varName = camel(g.slug) + "Page";
  const reg = new Registry(camel);
  for (const c of g.cases) for (const s of c.recipe.steps) if ("el" in s && !(s.k === "expectVisible" && !s.visible)) reg.nameFor(s.el.selector, s.el.name);
  const blocks = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const loc: LocFn = (sel) => `${varName}.${reg.nameFor(sel, "")}`;
    const open = (target: string, absolute: boolean) => `${varName}.open(${j(target)}${absolute ? ", true" : ""});`;
    const body = c.recipe.steps.flatMap((s) => cyStep(plan, s, loc, open, warn));
    return itBlock(plan, c, body, [`const ${varName} = new ${className}();`], lang, warnings);
  });
  const code = blocks.join("\n\n");
  const auth = g.noSession ? "" : "beforeEach(() => {\n  signIn();\n});\n\n";
  const imp = importsFor(code.replace(/\$el\(/g, ""), "../../", [
    `import { ${className} } from '../../pages/${g.slug}.page';`,
    ...(g.noSession ? [] : ["import { signIn } from '../../support/session';"]),
  ]);
  const getters = reg
    .entries()
    .map(([name, sel]) => `  /** ${sel.replace(/\*\//g, "")} */\n  get ${name}(): Cypress.Chainable<JQuery<HTMLElement>> {\n    return $el(${j(sel)});\n  }`)
    .join("\n\n");
  const page = `import { tela } from '../support/mapa';
${getters ? "import { $el } from '../support/locators';\n" : ""}
/** ${lang.pomDoc(g.name)} */
export class ${className} {
  open(path: string, absolute = false) {
    return cy.visit(absolute ? path : tela(path));
  }
${getters ? "\n" + getters + "\n" : ""}}
`;
  return { page, spec: `${imp}\n\ndescribe(${j(g.name)}, () => {\n${auth}${code}\n});\n` };
}

function supportFiles(plan: Plan): Map<string, string> {
  const o = plan.opts;
  const L = t(o.language);
  const f = new Map<string, string>();
  const e = plan.env;
  f.set(
    "cypress/support/env.ts",
    `export const LOGIN_URL: string = Cypress.env('LOGIN_URL') || ${j(plan.loginUrl)};
export const DEFAULT_PROFILE: string = Cypress.env(${j(e.defaultProfile)}) || ${j(plan.mainProfile)};

const PREFIX = ${j(e.prefix)};
const FIELD = { username: ${j(e.userField)}, password: ${j(e.passField)} } as const;

/** Reads a profile credential from the environment: cred('admin', 'password'). */
export function cred(profile: string, field: 'username' | 'password'): string {
  const name = profile.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const key = [PREFIX, name, FIELD[field]].filter(Boolean).join('_');
  const value = Cypress.env(key) as string | undefined;
  if (!value) throw new Error(\`Set \${key} in the .env file\`);
  return value;
}
`
  );
  f.set("cypress/support/generators.ts", generatorsTs());
  f.set(
    "cypress/support/errors.ts",
    `/** ${L.errorsDoc} */
export function watchErrors(): string[] {
  const errors: string[] = [];
  cy.intercept('**', (req) => {
    req.continue((res) => {
      if (
        res.statusCode >= 500 || (res.statusCode >= 400 && res.statusCode !== 401 && res.statusCode !== 403 && ['xhr', 'fetch'].includes(req.resourceType))
      )
        errors.push('HTTP ' + res.statusCode + ' at ' + req.url);
    });
  });
  cy.on('uncaught:exception', (e) => {
    errors.push('JS error: ' + e.message);
    return false;
  });
  return errors;
}
`
  );
  f.set(
    "cypress/support/locators.ts",
    `const ROLE_CSS: Record<string, string> = {
  button: 'button, [role=button], input[type=button], input[type=submit]',
  link: 'a, [role=link]',
  textbox: 'input:not([type]), input[type=text], input[type=email], input[type=search], input[type=tel], input[type=url], textarea, [role=textbox]',
  checkbox: 'input[type=checkbox], [role=checkbox]',
  radio: 'input[type=radio], [role=radio]',
  combobox: 'select, [role=combobox]',
  heading: 'h1, h2, h3, h4, h5, h6, [role=heading]',
  tab: '[role=tab]',
  menuitem: '[role=menuitem]',
  option: 'option, [role=option]',
  switch: '[role=switch]',
};

type El = Cypress.Chainable<JQuery<HTMLElement>>;

function nameOf(el: HTMLElement): string {
  return (
    el.getAttribute('aria-label') ||
    el.textContent ||
    (el as HTMLInputElement).value ||
    el.getAttribute('title') ||
    el.getAttribute('placeholder') ||
    ''
  ).trim();
}

/** ${o.language === "en" ? "Resolves platform selectors (CSS, role=…[name=…], text=…) to a Cypress element." : "Resolve seletores da plataforma (CSS, role=…[name=…], text=…) para um elemento do Cypress."} */
export function $el(selector: string): El {
  const role = selector.match(/^role=(\\w+)\\[name="(.*)"\\]$/);
  if (role) {
    const css = ROLE_CSS[role[1]] ?? \`[role=\${role[1]}]\`;
    return cy.get(css).filter((_i, el) => nameOf(el).includes(role[2])).first();
  }
  const text = selector.match(/^text="(.*)"$/);
  if (text) return cy.get<HTMLElement>('body').contains(text[1]);
  return cy.get(selector).first();
}

/** Passes when no visible element matches (or none exists). */
export function expectNotVisible(selector: string): void {
  cy.get('body').then(($body) => {
    expect($body.find(selector).filter(':visible').length).to.eq(0);
  });
}
`
  );
  f.set(
    "cypress/support/robot.ts",
    `/** ${o.language === "en" ? "Helpers for the robot's checks (field by label, open window, text on screen, tables)." : "Ajudantes das verificações do robô (campo pelo rótulo, janela aberta, texto na tela, tabelas)."} */
import { texto } from './mapa';

type El = Cypress.Chainable<JQuery<HTMLElement>>;

const FIELDS = 'input, textarea, select';

function findByLabel(doc: Document, label: string): HTMLElement | null {
  const want = label.replace(/[*:]+\\s*$/g, '').trim().toLowerCase();
  const labels = Array.from(doc.querySelectorAll('label')).filter((l) => (l.textContent ?? '').toLowerCase().includes(want));
  for (const l of labels) {
    const id = l.getAttribute('for');
    const byId = id ? doc.getElementById(id) : null;
    if (byId) return byId;
    const inside = l.querySelector<HTMLElement>(FIELDS);
    if (inside) return inside;
    const next = Array.from(doc.querySelectorAll<HTMLElement>(FIELDS)).find((e) => l.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (next) return next;
  }
  return Array.from(doc.querySelectorAll<HTMLElement>(FIELDS)).find((e) => (e.getAttribute('aria-label') ?? '').toLowerCase().includes(want)) ?? null;
}

/** Field located by its label text (associated label, or the first field after a loose <label>). */
export function byLabel(label: string): El {
  return cy
    .document()
    .should((doc) => {
      expect(findByLabel(doc, label), \`Field "\${label}"\`).to.not.equal(null);
    })
    .then((doc) => cy.wrap(Cypress.$(findByLabel(doc, label) as HTMLElement)));
}

const visibleText = ($body: JQuery<HTMLElement>): string => ($body[0] as HTMLElement).innerText;

/** Titles and windows visible right now, to explain a failure. */
function onScreen($body: JQuery<HTMLElement>): string {
  const seen = $body
    .find('[role=dialog], dialog, [class*="modal" i], [class*="drawer" i], h1, h2, h3')
    .filter(':visible')
    .toArray()
    .map((e) => (e.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 6);
  return seen.length ? seen.join(' | ') : '(none)';
}

/** Passes when a dialog/modal is visible. */
export function expectModalOpen(msg: string): void {
  cy.get('body', { timeout: 8000 }).should(($body) => {
    expect($body.find('[role=dialog], dialog, .modal, [class*="modal" i]').filter(':visible').length, msg).to.be.greaterThan(0);
  });
}

/** Passes when the text (case-insensitive regex source) is visible on the screen. */
export function expectTextVisible(source: string, msg: string): void {
  cy.get('body', { timeout: 8000 }).should(($body) => {
    expect(new RegExp(texto(source), 'i').test(visibleText($body)), \`\${msg} — on screen: \${onScreen($body)}\`).to.eq(true);
  });
}

/** Passes when the text is NOT on the screen. */
export function expectTextAbsent(source: string, msg: string): void {
  cy.get('body').should(($body) => {
    expect(new RegExp(texto(source), 'i').test(visibleText($body)), msg).to.eq(false);
  });
}

/** Clicks the confirm / yes / delete button of the open confirmation window. */
export function clickConfirm(): void {
  const re = /^(confirmar|sim|ok|excluir|apagar|remover|anular|enviar)/i;
  cy.get('button, [role=button], input[type=button], input[type=submit]')
    .filter(':visible')
    .filter((_i, el) => re.test(((el as HTMLElement).innerText || (el as HTMLInputElement).value || '').trim()))
    .last()
    .click();
}

const TABLE_PROBE_SRC = ${JSON.stringify(TABLE_PROBE_SRC)};

/** Sorts, filters and paginates the first tables of the screen and fails on any inconsistency (runs inside the page). */
export function expectTableOk(): void {
  cy.window()
    .then({ timeout: 60000 }, (win) => (win as unknown as { eval: (s: string) => Promise<{ message: string }[]> }).eval(TABLE_PROBE_SRC))
    .then((found) => {
      expect(found.map((a) => a.message).join(' | ')).to.eq('');
    });
}
`
  );
  f.set(
    "cypress/support/mapa.ts",
    `/**
 * ${o.language === "en" ? "Adjust the tests to another environment WITHOUT editing them." : "Ajuste os testes a outro ambiente SEM mexer neles."}
 *
 * TELAS  — ${o.language === "en" ? "swap a screen address the robot used for another one. Example: { '/startups': '/companies' }" : "troque um endereço de tela que o robô usou por outro. Exemplo: { '/startups': '/empresas' }"}
 * TEXTOS — ${o.language === "en" ? "swap an expected on-screen text (as it appears in the test) for another. Example: { 'Saved successfully': 'Registration done' }" : "troque um texto esperado na tela (como aparece no teste) por outro. Exemplo: { 'Salvo com sucesso': 'Cadastro realizado' }"}
 *
 * ${o.language === "en" ? "Empty = nothing changes." : "Vazio = nada muda."}
 */
export const TELAS: Record<string, string> = {};
export const TEXTOS: Record<string, string> = {};

export const tela = (path: string): string => TELAS[path] ?? path;
export const texto = (source: string): string => TEXTOS[source] ?? source;
`
  );
  f.set(
    "cypress/support/session.ts",
    `import { DEFAULT_PROFILE, LOGIN_URL, cred } from './env';

/** ${L.authDoc} */
export function signIn(): void {
  let username = '';
  let password = '';
  try {
    username = cred(DEFAULT_PROFILE, 'username');
    password = cred(DEFAULT_PROFILE, 'password');
  } catch {
    return; // ${L.authNoCreds}
  }
  cy.session(['session', DEFAULT_PROFILE], () => {
    cy.visit(LOGIN_URL);
    cy.get('input:not([type]), input[type="text"], input[type="email"], input[type="tel"]').first().type(username, { parseSpecialCharSequences: false });
    cy.get('input[type="password"]').first().type(password + '{enter}', { parseSpecialCharSequences: false, log: false });
    cy.document().its('readyState').should('eq', 'complete');
  });
}
`
  );
  f.set(
    "cypress/support/perf.ts",
    `/** Fails when the page took longer than \`ms\` to load (Navigation Timing API). */
export function expectLoadWithin(ms: number): void {
  cy.window().then((win) => {
    const n = win.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    expect(n ? Math.round(n.loadEventEnd) : 0, 'Page load time (ms)').to.be.at.most(ms);
  });
}
`
  );
  if (plan.uses.responsive) f.set("cypress/support/responsive.ts", responsiveCypressTs());
  f.set(
    "cypress/support/e2e.ts",
    `// Global Cypress support file. Shared helpers live in this folder.\n${plan.uses.a11y ? "import 'cypress-axe';\n" : "export {};\n"}`
  );
  return f;
}

export function cypressProject(plan: Plan, warnings: string[]): Map<string, string> {
  const o = plan.opts;
  const L = t(o.language);
  const bdd = o.style === "bdd";
  const files = supportFiles(plan);
  const e = plan.env;

  if (bdd) {
    const gk = gherkinArtifacts(plan, warnings);
    for (const [p, c] of gk) {
      if (p.startsWith("features/")) files.set(`cypress/e2e/${p.slice("features/".length)}`, c);
      else files.set(p.replace("src/locators", "cypress/support/locators-map"), c.replace("locators-map", "locators-map"));
    }
    // índice de seletores reescrito (caminhos relativos do Cypress)
    const idx = gk.get("src/locators/index.ts")!;
    files.set("cypress/support/locators-map/index.ts", idx);
    files.delete("src/locators/index.ts");
    const g = gherkin(o.language);
    const steps: string[] = [];
    const add = (kind: string, pat: string, args: string, body: string) =>
      steps.push(`${kind}(${j(pat)}, (${args}) => {\n  ${body}\n});`);
    add("Given", pattern(g.goto, 1), "path: string", "cy.visit(path);");
    add("When", pattern(g.click, 1), "name: string", "named(name).click();");
    add("When", pattern(g.fill, 2), "name: string, raw: string", "named(name).clear().type(value(raw), { parseSpecialCharSequences: false });");
    add("When", pattern(g.select, 2), "selected: string, name: string", "named(name).select(value(selected));");
    add("When", pattern(g.check, 1), "name: string", "named(name).check();");
    add("When", pattern(g.uncheck, 1), "name: string", "named(name).uncheck();");
    add("When", pattern(g.press, 2), "key: string, name: string", "named(name).type(KEYS[key] ?? key);");
    add("When", pattern(g.wait, 1, 0), "ms: number", "cy.wait(ms);");
    add("When", g.idle, "", "cy.document().its('readyState').should('eq', 'complete');");
    add("When", pattern(g.waitUrl, 1), "regex: string", "cy.url().should('match', toRegExp(regex));");
    add("Given", g.remember, "", "cy.url().then((u) => {\n    state.url = u;\n  });");
    add("Then", g.statusOk, "", "// cy.visit() already fails the test when the response is HTTP >= 400\n  cy.location('href').should('not.be.empty');");
    add("Then", g.titleSet, "", "cy.title().should('not.be.empty');");
    add("Then", pattern(g.title, 1), "title: string", "cy.title().should('eq', title);");
    add("Then", pattern(g.urlMatches, 1), "regex: string", "cy.url().should('match', toRegExp(regex));");
    add("Then", g.urlSame, "", "cy.url().then((u) => {\n    expect(u).to.eq(state.url);\n  });");
    add("Then", g.noErrors, "", "cy.then(() => {\n    expect(state.errors.join(' | ')).to.eq('');\n  });");
    add("Then", pattern(g.visible, 1), "name: string", "named(name).should('be.visible');");
    add("Then", pattern(g.notVisible, 1), "name: string", "expectNotVisible(select(name));");
    add("Then", g.a11y, "", "cy.injectAxe();\n  cy.checkA11y(undefined, { includedImpacts: ['serious', 'critical'] });");
    add("Then", pattern(g.perf, 1, 0), "ms: number", "expectLoadWithin(ms);");
    add("Then", pattern(g.invalid, 1), "name: string", "named(name).then(($el) => {\n    expect(($el[0] as HTMLInputElement).checkValidity()).to.eq(false);\n  });");
    files.set(
      "cypress/support/step_definitions/common.steps.ts",
      `import { Before, Given, Then, When } from '@badeball/cypress-cucumber-preprocessor';
import { cred } from '../env';
import { data } from '../generators';
import { $el, expectNotVisible } from '../locators';
import { expectLoadWithin } from '../perf';
import { locators } from '../locators-map';
import { signIn } from '../session';

const KEYS: Record<string, string> = ${JSON.stringify(KEYS)};
const state = { url: '', errors: [] as string[] };

function select(name: string): string {
  const scope = Cypress.spec.name.replace(/\\.feature$/, '');
  const selector = locators[scope]?.[name];
  if (!selector) throw new Error(\`Element "\${name}" is not mapped for "\${scope}"\`);
  return selector;
}

const named = (name: string) => $el(select(name));
const toRegExp = (source: string) => new RegExp(source.replace(/^\\/|\\/[a-z]*$/g, ''));

/** Replaces \${cpf}, \${unique_email}, \${credential:admin.password}… in step values. */
function value(raw: string): string {
  const m = raw.match(/^\\$\\{(.+)\\}$/);
  if (!m) return raw;
  const generated: Record<string, () => string> = {
    cpf: data.cpf,
    cnpj: data.cnpj,
${docMapEntries('    ')}
    unique_email: data.uniqueEmail,
    unique_user: data.uniqueUser,
    timestamp: () => String(Date.now()),
  };
  if (generated[m[1]]) return generated[m[1]]();
  const c = m[1].match(/^credential:([a-z0-9_]+)\\.(username|password)$/);
  if (c) return cred(c[1], c[2] as 'username' | 'password');
  throw new Error(\`Unknown variable: \${raw}\`);
}

Before(() => {
  state.errors = [];
  cy.intercept('**', (req) => {
    req.continue((res) => {
      if (
        res.statusCode >= 500 || (res.statusCode >= 400 && res.statusCode !== 401 && res.statusCode !== 403 && ['xhr', 'fetch'].includes(req.resourceType))
      )
        state.errors.push('HTTP ' + res.statusCode + ' at ' + req.url);
    });
  });
  cy.on('uncaught:exception', (e) => {
    state.errors.push('JS error: ' + e.message);
    return false;
  });
});

Before({ tags: 'not @sem-login' }, () => {
  signIn();
});

${steps.join("\n\n")}
`
    );
  } else {
    for (const g of plan.groups) {
      const dir = g.noSession ? "sem-sessao" : g.slug;
      if (o.style === "pom") {
        const r = pomSpec(plan, g, warnings);
        files.set(`cypress/pages/${g.slug}.page.ts`, r.page);
        files.set(`cypress/e2e/${dir}/${g.slug}.cy.ts`, r.spec);
      } else {
        files.set(`cypress/e2e/${dir}/${g.slug}.cy.ts`, simpleSpec(plan, g, warnings));
      }
    }
  }

  const envKeys = ["BASE_URL", "LOGIN_URL", e.defaultProfile, ...plan.profiles.flatMap((p) => [e.user(p.profile), e.pass(p.profile)])];
  const en = o.language === "en";
  const q = (s: string) => "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  const M = (pt: string, eng: string) => q(en ? eng : pt);
  const ambienteFn = `
const PASSWORD_KEYS = ${JSON.stringify(plan.profiles.map((p) => e.pass(p.profile)))};

/** ${en ? "Picks the environment: --env ambiente=homolog reads .env.homolog (otherwise .env is used). Also checks the URL and the passwords before the run." : "Escolhe o ambiente: --env ambiente=homolog lê o .env.homolog (sem isso, usa o .env). Também confere a URL e as senhas antes de rodar."} */
function ambiente(on: Cypress.PluginEvents, config: Cypress.PluginConfigOptions): Cypress.PluginConfigOptions {
  const nome = String(config.env.ambiente ?? '').trim();
  if (nome) {
    const file = path.resolve('.env.' + nome);
    if (!fs.existsSync(file)) throw new Error(${M("Arquivo .env.", "File .env.")} + nome + ${M(" não encontrado. Copie .env.example para .env.", " not found. Copy .env.example to .env.")} + nome + ${M(" e preencha.", " and fill it in.")});
    const vars = parse(fs.readFileSync(file));
    if (!vars.BASE_URL) throw new Error(${M("Defina BASE_URL em .env.", "Set BASE_URL in .env.")} + nome);
    for (const k of ENV_KEYS) if (vars[k]) config.env[k] = vars[k];
    config.baseUrl = vars.BASE_URL.replace(/\\/+$/, '');
    if (!vars.LOGIN_URL) config.env.LOGIN_URL = vars.BASE_URL;
    console.log(${M("Ambiente: ", "Environment: ")} + nome + ' (' + config.baseUrl + ')');
  }
  on('before:run', async () => {
    const semSenha = PASSWORD_KEYS.filter((k) => !config.env[k]);
    if (semSenha.length) console.warn(${M("⚠ Sem senha em: ", "⚠ No password in: ")} + semSenha.join(', ') + ${M(" — os testes que precisam de login vão falhar. Preencha no .env.", " — tests that need a login will fail. Fill them in the .env file.")});
    try {
      const r = await fetch(config.baseUrl ?? '', { signal: AbortSignal.timeout(15000) });
      if (r.status >= 500) console.warn(${M("⚠ O ambiente respondeu HTTP ", "⚠ The environment answered HTTP ")} + r.status + ' (' + config.baseUrl + ')');
    } catch {
      console.warn(${M("⚠ Não consegui abrir ", "⚠ Could not open ")} + config.baseUrl + ${M(" — confira a internet/VPN e o BASE_URL.", " — check the network/VPN and BASE_URL.")});
    }
  });
  return config;
}
`;
  const ev = o.extras.evidence;
  files.set(
    "cypress.config.ts",
    `import { defineConfig } from 'cypress';
import 'dotenv/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'dotenv';
${bdd ? "import createBundler from '@bahmutov/cypress-esbuild-preprocessor';\nimport { addCucumberPreprocessorPlugin } from '@badeball/cypress-cucumber-preprocessor';\nimport { createEsbuildPlugin } from '@badeball/cypress-cucumber-preprocessor/esbuild';\n" : ""}
const ENV_KEYS = ${JSON.stringify(envKeys)};
${ambienteFn}
export default defineConfig({
  e2e: {
    baseUrl: (process.env.BASE_URL || ${j(plan.baseUrl)}).replace(/\\/+$/, ''),
    specPattern: ${j(bdd ? "cypress/e2e/**/*.feature" : "cypress/e2e/**/*.cy.ts")},
    supportFile: 'cypress/support/e2e.ts',
    viewportWidth: 1920,
    viewportHeight: 1080,
    video: ${ev},
    screenshotOnRunFailure: true,
    retries: { runMode: 1, openMode: 0 }, // ${L.retriesNote}
    env: Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]])),
${
  bdd
    ? `    async setupNodeEvents(on, config) {
      await addCucumberPreprocessorPlugin(on, config);
      on('file:preprocessor', createBundler({ plugins: [createEsbuildPlugin(config)] }));
      return ambiente(on, config);
    },
`
    : `    setupNodeEvents(on, config) {
      return ambiente(on, config);
    },
`
}  },
});
`
  );
  files.set("tsconfig.json", tsconfig(plan, ["cypress", "cypress.config.ts"], { types: ["cypress", "node", ...(plan.uses.a11y ? ["cypress-axe"] : [])], module: "esnext", moduleResolution: "bundler" }));

  const pkg: any = {
    name: `${plan.name}-cypress`,
    version: "1.0.0",
    private: true,
    description: L.pkgDescription(plan.input.projectName),
    scripts: {
      test: "cypress run",
      "test:open": "cypress open",
      "test:homolog": "cypress run --env ambiente=homolog",
      "test:producao": "cypress run --env ambiente=producao",
      ...(o.quality ? qualityScripts() : {}),
    },
    devDependencies: {
      cypress: npmVer("cypress"),
      "@types/node": "^20.14.0",
      dotenv: "^16.4.5",
      typescript: npmVer("typescript"),
      ...(plan.uses.a11y ? { "cypress-axe": "^1.5.0", "axe-core": "^4.10.0" } : {}),
      ...(bdd ? { "@badeball/cypress-cucumber-preprocessor": "^21.0.0", "@bahmutov/cypress-esbuild-preprocessor": "^2.2.0", esbuild: "^0.24.0" } : {}),
      ...(o.quality ? QUALITY_DEV_DEPS : {}),
    },
    ...(bdd ? { "cypress-cucumber-preprocessor": { stepDefinitions: ["cypress/support/step_definitions/**/*.ts"] } } : {}),
  };
  files.set("package.json", JSON.stringify(pkg, null, 2) + "\n");
  for (const [k, v] of qualityFiles(plan, ["node_modules", "cypress/screenshots", "cypress/videos", "cypress/downloads"])) files.set(k, v);
  for (const amb of ["homolog", "producao"]) {
    files.set(
      `.env.${amb}.example`,
      `# ${en ? `Environment "${amb}": copy to ".env.${amb}", fill in and run: npm run test:${amb}` : `Ambiente "${amb}": copie para ".env.${amb}", preencha e rode: npm run test:${amb}`}
# ${en ? "Only what is filled in here replaces the .env values. BASE_URL is required." : "Só o que estiver preenchido aqui substitui o .env. BASE_URL é obrigatório."}
BASE_URL=
LOGIN_URL=
${plan.profiles.map((p) => `${e.user(p.profile)}=\n${e.pass(p.profile)}=`).join("\n") || `${e.user("admin")}=\n${e.pass("admin")}=`}
`
    );
  }
  files.set(".gitignore", "node_modules/\n.env\n.env.*\n!.env.example\n!.env.*.example\ncypress/screenshots/\ncypress/videos/\ncypress/downloads/\n");
  if (o.extras.ci) {
    files.set(
      ".github/workflows/tests.yml",
      ciWorkflow(plan, {
        setup: ["- uses: actions/setup-node@v4", "  with: { node-version: 20 }", "- run: npm ci || npm install"],
        run: "npx cypress run",
        artifact: "cypress/screenshots",
      })
    );
  }
  void envTs;
  return files;
}

export type { PlannedGroup };
