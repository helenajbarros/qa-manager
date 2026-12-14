import { Step } from "./ir";
import { ALL_GEN_NAMES, camelName } from "../br-docs";
import { Plan, PlannedCase, PlannedGroup, Registry, camel, pascal, parseValue, Val } from "./plan";
import { gherkin, t } from "./i18n";
import { ciWorkflow } from "./ts-common";
import { gherkinModel, pattern } from "./bdd-ts";
import { dataJava } from "./java-data";
import { testableSmellRules } from "../screen-smells";
import type { ProjectFit } from "../project-detect.service";
import { cfg, jp, resetCfg, javaDeps, JavaFw, envJava, outcomeJava, evidenceJava, playwrightSupport, seleniumSupport, pomXml } from "./java-support";

const q = (s: string) => JSON.stringify(s);

const RESERVED = new Set(
  "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record".split(" ")
);
const jid = (s: string) => (RESERVED.has(s) ? s + "Field" : s);

// ---------------------------------------------------------------- valores

function javaValue(v: Val): string {
  if (v.t === "lit") return q(v.s);
  if (v.t === "cred") return `Env.cred(${q(v.profile)}, ${q(v.field === "usuario" ? "username" : "password")})`;
  if ((ALL_GEN_NAMES as readonly string[]).includes(v.name)) return `Data.${camelName(v.name)}()`;
  return { cpf: "Data.cpf()", cnpj: "Data.cnpj()", email: "Data.uniqueEmail()", user: "Data.uniqueUser()", timestamp: "Data.timestamp()" }[v.name as "cpf" | "cnpj" | "email" | "user" | "timestamp"];
}

/** /src/flags (JS) → Pattern.compile(...) */
function javaRegex(lit: string): string {
  const m = lit.match(/^\/(.*)\/([a-z]*)$/s);
  const src = m ? m[1] : lit;
  const flags = m?.[2] || "";
  return `Pattern.compile(${q(src)}${flags.includes("i") ? ", Pattern.CASE_INSENSITIVE" : ""})`;
}

// ---------------------------------------------------------------- seletores (Selenium)

const xq = (s: string): string => {
  if (!s.includes("'")) return `'${s}'`;
  if (!s.includes('"')) return `"${s}"`;
  return "concat(" + s.split("'").map((p) => `'${p}'`).join(`, "'", `) + ")";
};

const ROLE_XPATH: Record<string, string> = {
  button: "self::button or (self::input and (@type='button' or @type='submit' or @type='reset')) or @role='button'",
  link: "(self::a and @href) or @role='link'",
  textbox: "(self::input and (not(@type) or @type='text' or @type='email' or @type='tel' or @type='search' or @type='url' or @type='password')) or self::textarea or @role='textbox'",
  checkbox: "(self::input and @type='checkbox') or @role='checkbox'",
  radio: "(self::input and @type='radio') or @role='radio'",
  combobox: "self::select or @role='combobox'",
  heading: "self::h1 or self::h2 or self::h3 or self::h4 or self::h5 or self::h6 or @role='heading'",
  tab: "@role='tab'",
  menuitem: "@role='menuitem'",
  option: "self::option or @role='option'",
  listitem: "self::li or @role='listitem'",
  img: "self::img or @role='img'",
  dialog: "self::dialog or @role='dialog'",
  row: "self::tr or @role='row'",
  cell: "self::td or @role='cell'",
};

/** Seletor da plataforma → expressão `By` do Selenium (null = sem equivalente). */
export function seleniumBy(sel: string): string | null {
  let m = sel.match(/^xpath=(.*)$/s);
  if (m) return `By.xpath(${q(m[1])})`;
  m = sel.match(/^text=(["'])(.*)\1$/s);
  if (m) return `By.xpath(${q(`//*[normalize-space(text())=${xq(m[2])}]`)})`;
  m = sel.match(/^text=(.*)$/s);
  if (m) return `By.xpath(${q(`//*[contains(normalize-space(text()), ${xq(m[1].trim())})]`)})`;
  m = sel.match(/^role=(\w+)(?:\[name=(["'])(.*)\2(?:\s*i)?\])?$/s);
  if (m) {
    const cond = ROLE_XPATH[m[1]];
    if (!cond) return null;
    const name = m[3];
    const nameCond =
      name === undefined
        ? ""
        : ` and (contains(normalize-space(.), ${xq(name)}) or @aria-label=${xq(name)} or @placeholder=${xq(name)} or @value=${xq(name)} or @title=${xq(name)} or @alt=${xq(name)} or @id=//label[contains(normalize-space(.), ${xq(name)})]/@for)`;
    return `By.xpath(${q(`//*[(${cond})${nameCond}]`)})`;
  }
  if (/^(role|text|xpath|nth|id|data-testid)=/.test(sel) || /:has-text\(|:text\(|:text-is\(|>>|:visible|:nth-match|:has\(|:right-of|:left-of|:near\(/.test(sel)) return null;
  return `By.cssSelector(${q(sel)})`;
}

export function javaUnsupported(fw: JavaFw, s: Step): string | null {
  const mk = marker(s);
  if (mk?.startsWith("@@denied:") && fw === "selenium-java") {
    const sel = JSON.parse(mk.slice(9)).sel as string;
    return seleniumBy(sel) === null ? `seletor sem equivalente no Selenium: ${sel.slice(0, 80)}` : null;
  }
  if (mk) return null;
  if (s.k === "raw") return `código sem equivalente: ${s.code.slice(0, 80)}`;
  if (fw === "selenium-java" && "el" in s && seleniumBy(s.el.selector) === null) return `seletor sem equivalente no Selenium: ${s.el.selector.slice(0, 80)}`;
  return null;
}

// ---------------------------------------------------------------- scripts da plataforma que viram Java de verdade

const STRLIT = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;
const SMELL_START = /^const __t = await page\.evaluate\(\(\) => document\.body \? document\.body\.innerText : ''\);$/;
const DENIED = new RegExp(`^const __negado = \\(await page\\.locator\\((${STRLIT})\\)\\.first\\(\\)\\.isVisible\\(\\)\\)(?: \\|\\| page\\.url\\(\\)\\.includes\\((${STRLIT})\\))? \\|\\| `);
const unq = (lit: string): string => (lit.startsWith('"') ? JSON.parse(lit) : lit.slice(1, -1).replace(/\\(.)/g, "$1"));
const ALERT_CSS = '[role="alert"], .error, .alert, .alert-danger, [class*="error"]';

/** Troca os trechos "raw" que a plataforma gera (texto quebrado, login negado) por marcadores que o Java sabe emitir. */
export function lowerRaw(steps: Step[]): Step[] {
  const out: Step[] = [];
  let inSmell = false;
  for (const s of steps) {
    if (s.k !== "raw") { out.push(s); continue; }
    const code = s.code.trim();
    if (SMELL_START.test(code)) { inSmell = true; out.push({ k: "raw", code: "@@smell-scan" }); continue; }
    if (inSmell) {
      if (code === "const __achados = [];" || /^if \(\/.*\/[a-z]*\.test\(__t\)\) __achados\.push\(.*\);$/.test(code)) continue;
      if (code === "expect(__achados.join(' | ')).toBe('');") { inSmell = false; out.push({ k: "raw", code: "@@smell-assert" }); continue; }
    }
    const d = code.match(DENIED);
    if (d) { out.push({ k: "raw", code: "@@denied:" + JSON.stringify({ sel: unq(d[1]), path: d[2] ? unq(d[2]) : "" }) }); continue; }
    if (code === "expect(__negado).toBe(true);" && out.some((x) => x.k === "raw" && x.code.startsWith("@@denied:"))) continue;
    out.push(s);
  }
  return out;
}

const stepsOf = (c: PlannedCase): Step[] => lowerRaw(c.recipe.steps);
const marker = (s: Step): string | null => (s.k === "raw" && s.code.startsWith("@@") ? s.code : null);

export function smellsJava(): string {
  const rules = testableSmellRules()
    .map((r) => `        {Pattern.compile(${q(r.source)}${r.flags.includes("i") ? ", Pattern.CASE_INSENSITIVE" : ""}), ${q(r.message)}},`)
    .join("\n");
  return `package ${cfg.support};

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** Signs on the screen text that are almost always bugs: undefined/NaN/[object Object], broken dates, unfilled templates, stack traces… */
public final class Smells {
    private static final Object[][] RULES = {
${rules}
    };

    private Smells() {}

    public static List<String> find(String text) {
        List<String> found = new ArrayList<>();
        String t = text == null ? "" : text.substring(0, Math.min(text.length(), 20000));
        for (Object[] rule : RULES) {
            if (((Pattern) rule[0]).matcher(t).find()) found.add((String) rule[1]);
        }
        return found;
    }
}
`;
}

// ---------------------------------------------------------------- passos

interface Ctx {
  declared: Set<string>;
}
type Loc = (selector: string, name: string) => string;
type Open = (target: string, capture: boolean) => string;

const decl = (c: Ctx, type: string, name: string, expr: string) => {
  const first = !c.declared.has(name);
  c.declared.add(name);
  return `${first ? type + " " : ""}${name} = ${expr};`;
};

function playwrightStep(plan: Plan, s: Step, loc: Loc, open: Open, c: Ctx, warn: (m: string) => void): string[] {
  const v = (raw: string) => javaValue(parseValue(raw, plan.opts, warn));
  switch (s.k) {
    case "watchErrors": return [decl(c, "List<String>", "errors", "Probe.watchErrors(page)")];
    case "goto": return [s.captureStatus ? decl(c, "Response", "response", open(s.target, true)) : `${open(s.target, false)};`];
    case "click": return [`${loc(s.el.selector, s.el.name)}.click();`];
    case "fill": return [`${loc(s.el.selector, s.el.name)}.fill(${v(s.value)});`];
    case "select": return [`${loc(s.el.selector, s.el.name)}.selectOption(${v(s.value)});`];
    case "check": return [`${loc(s.el.selector, s.el.name)}.${s.checked ? "check" : "uncheck"}();`];
    case "press": return [`${loc(s.el.selector, s.el.name)}.press(${q(s.key)});`];
    case "shot": return [`shot(${q(s.label)});`];
    case "wait": return [`page.waitForTimeout(${s.ms});`];
    case "waitIdle": return ["Probe.idle(page);"];
    case "waitUrl": return [`page.waitForURL(${javaRegex(s.regex)});`];
    case "rememberUrl": return [decl(c, "String", "urlBefore", "page.url()")];
    case "expectStatusOk": return ["assertTrue(response != null && response.status() < 400);"];
    case "expectTitleSet": return ["assertFalse(page.title().isEmpty());"];
    case "expectTitle": return [`assertEquals(${q(s.text)}, page.title());`];
    case "expectUrl": return [`assertTrue(${javaRegex(s.regex)}.matcher(page.url()).find());`];
    case "expectUrlSame": return ["assertEquals(urlBefore, page.url());"];
    case "expectNoErrors": return ['assertEquals("", String.join(" | ", errors));'];
    case "expectVisible": return [`${s.visible ? "assertTrue" : "assertFalse"}(${loc(s.el.selector, s.el.name)}.isVisible());`];
    case "expectInvalid": return [`assertEquals(Boolean.FALSE, ${loc(s.el.selector, s.el.name)}.evaluate("el => el.checkValidity()"));`];
    case "a11yAudit": return [decl(c, "List<String>", "a11y", "Probe.seriousA11y(page)")];
    case "expectA11y": return ['assertEquals("", String.join(" | ", a11y));'];
    case "measurePerf": return [decl(c, "long", "loadMs", "Probe.loadMs(page)")];
    case "expectPerf": return [`assertTrue(loadMs <= ${s.ms}, "Page load took " + loadMs + " ms (limit ${s.ms} ms)");`];
    case "responsive":
    case "expectResponsive": return ["// responsividade (celular/tablet): sem equivalente neste exportador"];
    case "comment": return [`// ${s.text}`];
    case "raw": {
      const mk = marker(s);
      if (mk === "@@smell-scan") return [decl(c, "List<String>", "smells", 'Smells.find(page.innerText("body"))')];
      if (mk === "@@smell-assert") return ['assertEquals("", String.join(" | ", smells));'];
      if (mk?.startsWith("@@denied:")) {
        const d = JSON.parse(mk.slice(9)) as { sel: string; path: string };
        return [decl(c, "boolean", "denied", `${loc(d.sel, "")}.isVisible()${d.path ? ` || page.url().contains(${q(d.path)})` : ""} || page.locator(${q(ALERT_CSS)}).count() > 0`), "assertTrue(denied);"];
      }
      return [`// TODO (no Java equivalent): ${s.code.replace(/\s+/g, " ")}`];
    }
  }
}

function seleniumStep(plan: Plan, s: Step, loc: Loc, open: Open, c: Ctx, warn: (m: string) => void): string[] {
  const v = (raw: string) => javaValue(parseValue(raw, plan.opts, warn));
  switch (s.k) {
    case "watchErrors": return ["Ui.clearLogs(driver);"];
    case "goto": return [`${open(s.target, false)};`];
    case "click": return [`Ui.click(driver, ${loc(s.el.selector, s.el.name)});`];
    case "fill": return [`Ui.fill(driver, ${loc(s.el.selector, s.el.name)}, ${v(s.value)});`];
    case "select": return [`Ui.select(driver, ${loc(s.el.selector, s.el.name)}, ${v(s.value)});`];
    case "check": return [`Ui.setChecked(driver, ${loc(s.el.selector, s.el.name)}, ${s.checked});`];
    case "press": return [`Ui.press(driver, ${loc(s.el.selector, s.el.name)}, ${q(s.key)});`];
    case "shot": return [`shot(${q(s.label)});`];
    case "wait": return [`Ui.sleep(${s.ms});`];
    case "waitIdle": return ["Ui.waitIdle(driver);"];
    case "waitUrl": return [`new WebDriverWait(driver, Duration.ofSeconds(10)).until(ExpectedConditions.urlMatches(${q(s.regex.replace(/^\/|\/[a-z]*$/g, ""))}));`];
    case "rememberUrl": return [decl(c, "String", "urlBefore", "driver.getCurrentUrl()")];
    case "expectStatusOk": return ["assertTrue(Ui.navigationOk(driver));"];
    case "expectTitleSet": return ["assertFalse(driver.getTitle().isEmpty());"];
    case "expectTitle": return [`assertEquals(${q(s.text)}, driver.getTitle());`];
    case "expectUrl": return [`assertTrue(${javaRegex(s.regex)}.matcher(driver.getCurrentUrl()).find());`];
    case "expectUrlSame": return ["assertEquals(urlBefore, driver.getCurrentUrl());"];
    case "expectNoErrors": return ['assertEquals("", String.join(" | ", Ui.errors(driver)));'];
    case "expectVisible": return [`${s.visible ? "assertTrue" : "assertFalse"}(Ui.isVisible(driver, ${loc(s.el.selector, s.el.name)}));`];
    case "expectInvalid": return [`assertTrue(Ui.isInvalid(driver, ${loc(s.el.selector, s.el.name)}));`];
    case "a11yAudit": return [decl(c, "List<String>", "a11y", "Ui.seriousA11y(driver)")];
    case "expectA11y": return ['assertEquals("", String.join(" | ", a11y));'];
    case "measurePerf": return [decl(c, "long", "loadMs", "Ui.loadMs(driver)")];
    case "expectPerf": return [`assertTrue(loadMs <= ${s.ms}, "Page load took " + loadMs + " ms (limit ${s.ms} ms)");`];
    case "responsive":
    case "expectResponsive": return ["// responsividade (celular/tablet): sem equivalente neste exportador"];
    case "comment": return [`// ${s.text}`];
    case "raw": {
      const mk = marker(s);
      if (mk === "@@smell-scan") return [decl(c, "List<String>", "smells", 'Smells.find(driver.findElement(By.tagName("body")).getText())')];
      if (mk === "@@smell-assert") return ['assertEquals("", String.join(" | ", smells));'];
      if (mk?.startsWith("@@denied:")) {
        const d = JSON.parse(mk.slice(9)) as { sel: string; path: string };
        return [decl(c, "boolean", "denied", `Ui.isVisible(driver, ${loc(d.sel, "")})${d.path ? ` || driver.getCurrentUrl().contains(${q(d.path)})` : ""} || !driver.findElements(By.cssSelector(${q(ALERT_CSS)})).isEmpty()`), "assertTrue(denied);"];
      }
      return [`// TODO (no Java equivalent): ${s.code.replace(/\s+/g, " ")}`];
    }
  }
}

// ---------------------------------------------------------------- imports

function imports(code: string, fw: JavaFw, extra: string[] = []): string {
  const has = (re: RegExp) => re.test(code);
  const lines = new Set<string>(extra);
  const ng = cfg.runner === "testng";
  if (has(/\bassert(True|False|Equals)\(/)) lines.add(ng ? "import static org.testng.Assert.*;" : "import static org.junit.jupiter.api.Assertions.*;");
  if (has(/@Test\b/)) lines.add(ng ? "import org.testng.annotations.Test;" : "import org.junit.jupiter.api.Test;");
  if (has(/@DisplayName\b/)) lines.add("import org.junit.jupiter.api.DisplayName;");
  if (has(/@Disabled\b/)) lines.add("import org.junit.jupiter.api.Disabled;");
  if (has(/\bPattern\b/)) lines.add("import java.util.regex.Pattern;");
  if (has(/\bList</)) lines.add("import java.util.List;");
  if (has(/\bDuration\./)) lines.add("import java.time.Duration;");
  if (has(/\bEnv\./)) lines.add(`import ${cfg.support}.Env;`);
  if (has(/\bData\./)) lines.add(`import ${cfg.support}.Data;`);
  if (has(/\bSmells\./)) lines.add(`import ${cfg.support}.Smells;`);
  if (fw === "playwright-java") {
    if (has(/\bProbe\./)) lines.add(`import ${cfg.support}.Probe;`);
    if (has(/\bResponse\b/)) lines.add("import com.microsoft.playwright.Response;");
    if (has(/\bLocator\b/)) lines.add("import com.microsoft.playwright.Locator;");
    if (has(/\bPage\b(?!Test)/) && !has(/\bPage\.NavigateOptions/)) lines.add("import com.microsoft.playwright.Page;");
    if (has(/\bPage\.NavigateOptions/)) lines.add("import com.microsoft.playwright.Page;");
    if (has(/\bWaitUntilState\b/)) lines.add("import com.microsoft.playwright.options.WaitUntilState;");
  } else {
    if (has(/\bUi\./)) lines.add(`import ${cfg.support}.Ui;`);
    if (has(/\bBy\./)) lines.add("import org.openqa.selenium.By;");
    if (has(/\bWebDriver\b/)) lines.add("import org.openqa.selenium.WebDriver;");
    if (has(/\bWebDriverWait\b/)) lines.add("import org.openqa.selenium.support.ui.WebDriverWait;");
    if (has(/\bExpectedConditions\b/)) lines.add("import org.openqa.selenium.support.ui.ExpectedConditions;");
  }
  const all = [...lines];
  const statics = all.filter((l) => l.startsWith("import static")).sort();
  const rest = all.filter((l) => !l.startsWith("import static")).sort();
  return [...statics, ...(statics.length && rest.length ? [""] : []), ...rest].join("\n");
}

// ---------------------------------------------------------------- testes

/** camelCase com no máximo `max` letras, cortando só entre palavras. */
function shortCamel(title: string, max: number): string {
  const words = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  const kept: string[] = [];
  let len = 0;
  for (const w of words) {
    if (len + w.length > max && kept.length) break;
    kept.push(w);
    len += w.length;
  }
  const id = kept.map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1))).join("");
  return /^\d/.test(id) ? "t" + id[0].toUpperCase() + id.slice(1) : id;
}

function methodName(title: string, used: Set<string>): string {
  const base = jid(shortCamel(title, 48) || "caso");
  let n = base;
  for (let i = 2; used.has(n); i++) n = `${base}${i}`;
  used.add(n);
  return n;
}

const javadoc = (s: string) => s.replace(/\*\//g, "* /").replace(/\s+/g, " ");

function testMethod(plan: Plan, fw: JavaFw, c: PlannedCase, name: string, body: string[], pre: string[], warnings: string[]): string {
  const L = t(plan.opts.language);
  const unsup = stepsOf(c).map((s) => javaUnsupported(fw, s)).find(Boolean);
  const skip = !!unsup || c.recipe.multiTab;
  if (skip) warnings.push(`"${c.title}": ${L.skippedNote} (${(unsup || "multi-tab").slice(0, 80)}).`);
  const ng = cfg.runner === "testng";
  const title = q(c.title.replace(/\s+/g, " "));
  const lines = [
    ...(ng
      ? [...(skip ? [`    // ${javadoc(L.skippedNote)}`] : []), `    @Test(${skip ? "enabled = false, " : ""}description = ${title})`]
      : ["    @Test", `    @DisplayName(${title})`, ...(skip ? [`    @Disabled(${q(L.skippedNote)})`] : [])]),
    `    ${ng ? "public " : ""}void ${name}() {`,
    ...(c.failedNote ? [`        // ⚠ ${javadoc(L.failedLast)}${c.failedNote !== "-" ? ": " + javadoc(c.failedNote) : "."}`] : []),
    ...[...pre, ...body].map((l) => (l ? "        " + l : l)),
    "    }",
  ];
  return lines.join("\n");
}

const className = (g: PlannedGroup) => pascal(g.slug);
const handle = (fw: JavaFw) => (fw === "playwright-java" ? "page" : "driver");

function directLoc(fw: JavaFw, warn: (m: string) => void): Loc {
  return fw === "playwright-java" ? (sel) => `page.locator(${q(sel)}).first()` : (sel) => seleniumBy(sel) ?? (warn(`seletor sem equivalente: ${sel}`), `By.cssSelector(${q(sel)})`);
}
function directOpen(fw: JavaFw): Open {
  return fw === "playwright-java"
    ? (target, capture) => `page.navigate(Env.url(${q(target)}), new Page.NavigateOptions().setWaitUntil(WaitUntilState.DOMCONTENTLOADED))`
    : (target) => `driver.get(Env.url(${q(target)}))`;
}

const classDecl = (cls: string) => `${cfg.runner === "testng" ? "public " : ""}class ${cls} extends BaseTest {`;
function classHeader(g: PlannedGroup, cls: string): string[] {
  return [`/** ${javadoc(g.name)} */`, classDecl(`${cls}${cfg.testSuffix}`)];
}

/** TestNG usa assertEquals(atual, esperado): troca a ordem dos argumentos gerados em formato JUnit. */
export function swapAssertEquals(code: string): string {
  let out = "";
  let i = 0;
  const key = "assertEquals(";
  while (i < code.length) {
    const at = code.indexOf(key, i);
    if (at < 0) { out += code.slice(i); break; }
    out += code.slice(i, at);
    let depth = 1;
    let j = at + key.length;
    let str = "";
    const parts: string[] = [];
    let cur = "";
    for (; j < code.length && depth > 0; j++) {
      const ch = code[j];
      if (str) {
        cur += ch;
        if (ch === "\\") cur += code[++j];
        else if (ch === str) str = "";
        continue;
      }
      if (ch === '"' || ch === "'") { str = ch; cur += ch; continue; }
      if (ch === "(") depth++;
      if (ch === ")") { depth--; if (depth === 0) break; }
      if (ch === "," && depth === 1) { parts.push(cur.trim()); cur = ""; continue; }
      cur += ch;
    }
    parts.push(cur.trim());
    out += parts.length === 2 ? `assertEquals(${parts[1]}, ${parts[0]})` : code.slice(at, j + 1);
    i = j + 1;
  }
  return out;
}
const finish = (code: string) => (cfg.runner === "testng" ? swapAssertEquals(code) : code);
const noSessionOverride = (g: PlannedGroup) => (g.noSession ? ["", "    @Override", "    protected boolean authenticated() {", "        return false;", "    }", ""] : [""]);

function simpleClass(plan: Plan, fw: JavaFw, g: PlannedGroup, warnings: string[]): string {
  const used = new Set<string>();
  const cls = className(g);
  const methods = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const ctx: Ctx = { declared: new Set() };
    const step = fw === "playwright-java" ? playwrightStep : seleniumStep;
    const body = stepsOf(c).flatMap((s) => step(plan, s, directLoc(fw, warn), directOpen(fw), ctx, warn));
    return testMethod(plan, fw, c, methodName(c.title, used), body, [], warnings);
  });
  const code = finish([...classHeader(g, cls), ...noSessionOverride(g).slice(0, -1), ...(g.noSession ? [""] : []), methods.join("\n\n"), "}"].join("\n"));
  return `package ${cfg.tests};\n\n${imports(code, fw, [`import ${cfg.support}.BaseTest;`])}\n\n${code}\n`.replace(/\n\n\n+/g, "\n\n");
}

function pomFiles(plan: Plan, fw: JavaFw, g: PlannedGroup, warnings: string[]): { page: string; test: string } {
  const L = t(plan.opts.language);
  const cls = className(g);
  const pageCls = `${cls}${cfg.pageSuffix}`;
  const varName = `${camel(g.slug)}Page`;
  const reg = new Registry((s) => jid(camel(s)));
  const pomOk = (c: PlannedCase) => !c.recipe.multiTab && !stepsOf(c).some((s) => javaUnsupported(fw, s));
  for (const c of g.cases) if (pomOk(c)) for (const s of stepsOf(c)) if ("el" in s) reg.nameFor(s.el.selector, s.el.name);
  const used = new Set<string>();
  const step = fw === "playwright-java" ? playwrightStep : seleniumStep;
  const methods = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const pom = pomOk(c);
    const loc: Loc = pom ? (sel) => `${varName}.${reg.nameFor(sel, "")}()` : directLoc(fw, warn);
    const open: Open = pom
      ? (target) => `${varName}.open(${q(target)})`
      : directOpen(fw);
    const ctx: Ctx = { declared: new Set() };
    const body = stepsOf(c).flatMap((s) => step(plan, s, loc, open, ctx, warn));
    const pre = pom ? [`${pageCls} ${varName} = new ${pageCls}(${handle(fw)});`] : [];
    return testMethod(plan, fw, c, methodName(c.title, used), body, pre, warnings);
  });
  const testCode = finish([`/** ${javadoc(g.name)} */`, classDecl(`${cls}${cfg.testSuffix}`), ...noSessionOverride(g).slice(0, -1), ...(g.noSession ? [""] : []), methods.join("\n\n"), "}"].join("\n"));
  const test = `package ${cfg.tests};\n\n${imports(testCode, fw, [`import ${cfg.support}.BaseTest;`, `import ${cfg.pages}.${pageCls};`])}\n\n${testCode}\n`.replace(/\n\n\n+/g, "\n\n");

  let pageSrc: string;
  if (fw === "playwright-java") {
    const getters = reg
      .entries()
      .map(([name, sel]) => `    public Locator ${name}() {\n        return page.locator(${q(sel)}).first();\n    }`)
      .join("\n\n");
    pageSrc = `package ${cfg.pages};

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Response;
import com.microsoft.playwright.options.WaitUntilState;
import ${cfg.support}.Env;

/** ${javadoc(L.pomDoc(g.name))} */
public class ${pageCls} {
    private final Page page;

    public ${pageCls}(Page page) {
        this.page = page;
    }

    public Response open(String target) {
        return page.navigate(Env.url(target), new Page.NavigateOptions().setWaitUntil(WaitUntilState.DOMCONTENTLOADED));
    }
${getters ? "\n" + getters + "\n" : ""}}
`;
  } else {
    const getters = reg
      .entries()
      .map(([name, sel]) => `    public By ${name}() {\n        return ${seleniumBy(sel) ?? `By.cssSelector(${q(sel)})`};\n    }`)
      .join("\n\n");
    pageSrc = `package ${cfg.pages};

import org.openqa.selenium.By;
import org.openqa.selenium.WebDriver;
import ${cfg.support}.Env;

/** ${javadoc(L.pomDoc(g.name))} */
public class ${pageCls} {
    private final WebDriver driver;

    public ${pageCls}(WebDriver driver) {
        this.driver = driver;
    }

    public void open(String target) {
        driver.get(Env.url(target));
    }
${getters ? "\n" + getters + "\n" : ""}}
`;
  }
  return { page: pageSrc, test };
}

// ---------------------------------------------------------------- BDD (Cucumber)

function bddFiles(plan: Plan, fw: JavaFw, warnings: string[]): Map<string, string> {
  const o = plan.opts;
  const g = gherkin(o.language);
  const L = t(o.language);
  const files = new Map<string, string>();
  const pw = fw === "playwright-java";
  const skipCase = (c: PlannedCase) => !pw && stepsOf(c).some((s) => javaUnsupported(fw, s) !== null && s.k !== "raw");
  const model = gherkinModel(plan, warnings, skipCase, lowerRaw);
  for (const grp of plan.groups) files.set(`${cfg.featuresDir}/${grp.slug}.feature`, model.features.get(grp.slug)!);

  // Locators: escopo (nome do .feature) → nome legível → seletor
  const groupsSrc = plan.groups
    .map((grp) => {
      const rows = model.locators.get(grp.slug)!;
      const entries = rows.map(([name, sel]) => `            Map.entry(${q(name)}, ${pw ? q(sel) : (seleniumBy(sel) ?? `By.cssSelector(${q(sel)})`)})`).join(",\n");
      return `        ALL.put(${q(grp.slug)}, ${rows.length ? `Map.ofEntries(\n${entries})` : "Map.of()"});`;
    })
    .join("\n");
  const valType = pw ? "String" : "By";
  files.set(
    `${jp(cfg.steps)}/Locators.java`,
    `package ${cfg.steps};

${pw ? "" : "import org.openqa.selenium.By;\n"}import java.util.HashMap;
import java.util.Map;

/** ${javadoc(L.pomDoc("features/*.feature"))} Named elements of each feature file. */
final class Locators {
    private static final Map<String, Map<String, ${valType}>> ALL = new HashMap<>();

    static {
${groupsSrc}
    }

    private Locators() {}

    static ${valType} get(String scope, String name) {
        ${valType} selector = ALL.getOrDefault(scope, Map.of()).get(name);
        if (selector == null) throw new IllegalStateException("Element \\"" + name + "\\" is not mapped for \\"" + scope + "\\"");
        return selector;
    }
}
`
  );

  const genCases = [
    ...(ALL_GEN_NAMES as readonly string[]).map((n) => `            case ${q(n)}: return Data.${camelName(n)}();`),
    '            case "cpf": return Data.cpf();',
    '            case "cnpj": return Data.cnpj();',
    '            case "unique_email": return Data.uniqueEmail();',
    '            case "unique_user": return Data.uniqueUser();',
    '            case "timestamp": return Data.timestamp();',
  ].join("\n");
  files.set(
    `${jp(cfg.steps)}/World.java`,
    `package ${cfg.steps};

${pw ? "import com.microsoft.playwright.BrowserContext;\nimport com.microsoft.playwright.Locator;\nimport com.microsoft.playwright.Page;\nimport com.microsoft.playwright.Response;\n" : "import org.openqa.selenium.WebDriver;\n"}import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import ${cfg.support}.Data;
import ${cfg.support}.Env;

/** State of one scenario, shared by hooks and steps (injected by PicoContainer). */
public class World {
${pw ? "    BrowserContext context;\n    Page page;\n    Response lastResponse;\n" : "    WebDriver driver;\n"}    String scope = "";
    String rememberedUrl = "";
    List<String> errors = new ArrayList<>();
${pw ? `
    /** Resolves a named element of the current feature (Locators.java). */
    Locator locate(String name) {
        return page.locator(Locators.get(scope, name)).first();
    }
` : `
    /** Resolves a named element of the current feature (Locators.java). */
    org.openqa.selenium.By locate(String name) {
        return Locators.get(scope, name);
    }
`}
    /** Replaces \${cpf}, \${unique_email}, \${credential:admin.password}… in step values. */
    String value(String raw) {
        Matcher m = Pattern.compile("^\\\\$\\\\{(.+)}$").matcher(raw);
        if (!m.matches()) return raw;
        String key = m.group(1);
        switch (key) {
${genCases}
            default:
                break;
        }
        Matcher c = Pattern.compile("^credential:([a-z0-9_]+)\\\\.(username|password)$").matcher(key);
        if (c.matches()) return Env.cred(c.group(1), c.group(2));
        throw new IllegalArgumentException("Unknown variable: " + raw);
    }
}
`
  );

  const ev = o.extras.evidence;
  if (pw) {
    files.set(
      `${jp(cfg.steps)}/Hooks.java`,
      `package ${cfg.steps};

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.Page;
import io.cucumber.java.After;
import io.cucumber.java.AfterStep;
import io.cucumber.java.Before;
import io.cucumber.java.Scenario;
import java.nio.file.Path;
${ev ? "import java.nio.file.Paths;\n" : ""}import ${cfg.support}.Browsers;
import ${cfg.support}.Probe;

/** Opens an isolated browser context per scenario; attaches a screenshot to every step. */
public class Hooks {
    private final World world;

    public Hooks(World world) {
        this.world = world;
    }

    @Before
    public void open(Scenario scenario) {
        boolean noSession = scenario.getSourceTagNames().contains("@sem-login");
        String uri = scenario.getUri().getPath();
        world.scope = uri.substring(uri.lastIndexOf('/') + 1).replace(".feature", "");
        Browser.NewContextOptions options = new Browser.NewContextOptions().setViewportSize(1920, 1080);
        if (!noSession) {
            Path state = Session.state(Browsers.get());
            if (state != null) options.setStorageStatePath(state);
        }
${ev ? '        options.setRecordVideoDir(Paths.get("reports", "videos"));\n' : ""}        world.context = Browsers.get().newContext(options);
        world.page = world.context.newPage();
        world.errors = Probe.watchErrors(world.page);
    }
${
  ev
    ? `
    @AfterStep
    public void attachScreenshot(Scenario scenario) {
        try {
            scenario.attach(world.page.screenshot(new Page.ScreenshotOptions().setFullPage(true)), "image/png", "step");
        } catch (RuntimeException ignored) {
            // ${L.stepShotSkip}
        }
    }
`
    : ""
}
    @After
    public void close() {
        world.context.close();
    }
}
`
    );
    files.set(
      `${jp(cfg.steps)}/Session.java`,
      `package ${cfg.steps};

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.options.LoadState;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import ${cfg.support}.Env;

/** ${L.authDoc} */
final class Session {
    private static final Path STATE = Paths.get(".auth", "user.json");
    private static boolean tried;
    private static boolean available;

    private Session() {}

    static synchronized Path state(Browser browser) {
        if (tried) return available ? STATE : null;
        tried = true;
        String username;
        String password;
        try {
            username = Env.cred(Env.DEFAULT_PROFILE, "username");
            password = Env.cred(Env.DEFAULT_PROFILE, "password");
        } catch (IllegalStateException e) {
            return null; // ${L.authNoCreds}
        }
        try (BrowserContext context = browser.newContext()) {
            Page page = context.newPage();
            page.navigate(Env.LOGIN_URL);
            page.locator("input:not([type]), input[type=\\"text\\"], input[type=\\"email\\"], input[type=\\"tel\\"]").first().fill(username);
            Locator field = page.locator("input[type=\\"password\\"]").first();
            field.fill(password);
            field.press("Enter");
            try {
                page.waitForLoadState(LoadState.NETWORKIDLE);
            } catch (RuntimeException ignored) {
                // the page may keep polling: continue
            }
            Files.createDirectories(STATE.getParent());
            context.storageState(new BrowserContext.StorageStateOptions().setPath(STATE));
            available = true;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return available ? STATE : null;
    }
}
`
    );
  } else {
    files.set(
      `${jp(cfg.steps)}/Hooks.java`,
      `package ${cfg.steps};

import io.cucumber.java.After;
import io.cucumber.java.AfterStep;
import io.cucumber.java.Before;
import io.cucumber.java.Scenario;
import org.openqa.selenium.OutputType;
import org.openqa.selenium.TakesScreenshot;
import ${cfg.support}.Browser;
import ${cfg.support}.Ui;

/** Opens a fresh Chrome per scenario (signed in unless tagged @sem-login); attaches a screenshot to every step. */
public class Hooks {
    private final World world;

    public Hooks(World world) {
        this.world = world;
    }

    @Before
    public void open(Scenario scenario) {
        boolean noSession = scenario.getSourceTagNames().contains("@sem-login");
        String uri = scenario.getUri().getPath();
        world.scope = uri.substring(uri.lastIndexOf('/') + 1).replace(".feature", "");
        world.driver = Browser.start();
        if (!noSession) Ui.login(world.driver);
        Ui.clearLogs(world.driver);
    }
${
  ev
    ? `
    @AfterStep
    public void attachScreenshot(Scenario scenario) {
        try {
            scenario.attach(((TakesScreenshot) world.driver).getScreenshotAs(OutputType.BYTES), "image/png", "step");
        } catch (RuntimeException ignored) {
            // ${L.stepShotSkip}
        }
    }
`
    : ""
}
    @After
    public void close() {
        world.driver.quit();
    }
}
`.replace(ev ? "" : "import org.openqa.selenium.OutputType;\nimport org.openqa.selenium.TakesScreenshot;\n", "")
    );
  }

  // Passos reutilizáveis
  const step = (kind: "Given" | "When" | "Then", pat: string, params: string, body: string[]) =>
    `    @${kind}(${q(pat)})\n    public void ${"step" + Math.abs(hash(pat + params))}(${params}) {\n${body.map((l) => "        " + l).join("\n")}\n    }`;
  const S = (n: string) => `String ${n}`;
  const steps: string[] = [];
  const loc = "world.locate(name)";
  if (pw) {
    steps.push(
      step("Given", pattern(g.goto, 1), S("path"), ["world.lastResponse = world.page.navigate(Env.url(path), new Page.NavigateOptions().setWaitUntil(WaitUntilState.DOMCONTENTLOADED));"]),
      step("When", pattern(g.click, 1), S("name"), [`${loc}.click();`]),
      step("When", pattern(g.fill, 2), `${S("name")}, ${S("raw")}`, [`${loc}.fill(world.value(raw));`]),
      step("When", pattern(g.select, 2), `${S("value")}, ${S("name")}`, [`${loc}.selectOption(world.value(value));`]),
      step("When", pattern(g.check, 1), S("name"), [`${loc}.check();`]),
      step("When", pattern(g.uncheck, 1), S("name"), [`${loc}.uncheck();`]),
      step("When", pattern(g.press, 2), `${S("key")}, ${S("name")}`, [`${loc}.press(key);`]),
      step("When", pattern(g.wait, 1, 0), "int ms", ["world.page.waitForTimeout(ms);"]),
      step("When", g.idle, "", ["Probe.idle(world.page);"]),
      step("When", pattern(g.waitUrl, 1), S("regex"), ["world.page.waitForURL(Pattern.compile(stripSlashes(regex)));"]),
      step("Given", g.remember, "", ["world.rememberedUrl = world.page.url();"]),
      step("Then", g.statusOk, "", ["assertTrue(world.lastResponse != null && world.lastResponse.status() < 400);"]),
      step("Then", g.titleSet, "", ["assertFalse(world.page.title().isEmpty());"]),
      step("Then", pattern(g.title, 1), S("title"), ["assertEquals(title, world.page.title());"]),
      step("Then", pattern(g.urlMatches, 1), S("regex"), ["assertTrue(Pattern.compile(stripSlashes(regex)).matcher(world.page.url()).find());"]),
      step("Then", g.urlSame, "", ["assertEquals(world.rememberedUrl, world.page.url());"]),
      step("Then", g.noErrors, "", ['assertEquals("", String.join(" | ", world.errors));']),
      step("Then", pattern(g.visible, 1), S("name"), [`assertTrue(${loc}.isVisible());`]),
      step("Then", pattern(g.notVisible, 1), S("name"), [`assertFalse(${loc}.isVisible());`]),
      step("Then", pattern(g.invalid, 1), S("name"), [`assertEquals(Boolean.FALSE, ${loc}.evaluate("el => el.checkValidity()"));`]),
      step("Then", g.smell, "", ["assertEquals(\"\", String.join(\" | \", Smells.find(world.page.innerText(\"body\"))));"]),
      step("Then", pattern(g.denied, 1), S("name"), [`assertTrue(${loc}.isVisible() || world.page.locator(${q(ALERT_CSS)}).count() > 0);`]),
      step("Then", pattern(g.deniedAt, 2), `${S("path")}, ${S("name")}`, [`assertTrue(${loc}.isVisible() || world.page.url().contains(path) || world.page.locator(${q(ALERT_CSS)}).count() > 0);`]),
      step("Then", g.a11y, "", plan.uses.a11y ? ['assertEquals("", String.join(" | ", Probe.seriousA11y(world.page)));'] : ["// no accessibility checks were recorded in this project"]),
      step("Then", pattern(g.perf, 1, 0), "int ms", ["long loadMs = Probe.loadMs(world.page);", 'assertTrue(loadMs <= ms, "Page load took " + loadMs + " ms (limit " + ms + " ms)");'])
    );
  } else {
    steps.push(
      step("Given", pattern(g.goto, 1), S("path"), ["world.driver.get(Env.url(path));"]),
      step("When", pattern(g.click, 1), S("name"), [`Ui.click(world.driver, ${loc});`]),
      step("When", pattern(g.fill, 2), `${S("name")}, ${S("raw")}`, [`Ui.fill(world.driver, ${loc}, world.value(raw));`]),
      step("When", pattern(g.select, 2), `${S("value")}, ${S("name")}`, [`Ui.select(world.driver, ${loc}, world.value(value));`]),
      step("When", pattern(g.check, 1), S("name"), [`Ui.setChecked(world.driver, ${loc}, true);`]),
      step("When", pattern(g.uncheck, 1), S("name"), [`Ui.setChecked(world.driver, ${loc}, false);`]),
      step("When", pattern(g.press, 2), `${S("key")}, ${S("name")}`, [`Ui.press(world.driver, ${loc}, key);`]),
      step("When", pattern(g.wait, 1, 0), "int ms", ["Ui.sleep(ms);"]),
      step("When", g.idle, "", ["Ui.waitIdle(world.driver);"]),
      step("When", pattern(g.waitUrl, 1), S("regex"), ["new WebDriverWait(world.driver, Duration.ofSeconds(10)).until(ExpectedConditions.urlMatches(stripSlashes(regex)));"]),
      step("Given", g.remember, "", ["world.rememberedUrl = world.driver.getCurrentUrl();"]),
      step("Then", g.statusOk, "", ["assertTrue(Ui.navigationOk(world.driver));"]),
      step("Then", g.titleSet, "", ["assertFalse(world.driver.getTitle().isEmpty());"]),
      step("Then", pattern(g.title, 1), S("title"), ["assertEquals(title, world.driver.getTitle());"]),
      step("Then", pattern(g.urlMatches, 1), S("regex"), ["assertTrue(Pattern.compile(stripSlashes(regex)).matcher(world.driver.getCurrentUrl()).find());"]),
      step("Then", g.urlSame, "", ["assertEquals(world.rememberedUrl, world.driver.getCurrentUrl());"]),
      step("Then", g.noErrors, "", ['assertEquals("", String.join(" | ", Ui.errors(world.driver)));']),
      step("Then", pattern(g.visible, 1), S("name"), [`assertTrue(Ui.isVisible(world.driver, ${loc}));`]),
      step("Then", pattern(g.notVisible, 1), S("name"), [`assertFalse(Ui.isVisible(world.driver, ${loc}));`]),
      step("Then", pattern(g.invalid, 1), S("name"), [`assertTrue(Ui.isInvalid(world.driver, ${loc}));`]),
      step("Then", g.smell, "", ["assertEquals(\"\", String.join(\" | \", Smells.find(world.driver.findElement(By.tagName(\"body\")).getText())));"]),
      step("Then", pattern(g.denied, 1), S("name"), [`assertTrue(Ui.isVisible(world.driver, ${loc}) || !world.driver.findElements(By.cssSelector(${q(ALERT_CSS)})).isEmpty());`]),
      step("Then", pattern(g.deniedAt, 2), `${S("path")}, ${S("name")}`, [`assertTrue(Ui.isVisible(world.driver, ${loc}) || world.driver.getCurrentUrl().contains(path) || !world.driver.findElements(By.cssSelector(${q(ALERT_CSS)})).isEmpty());`]),
      step("Then", g.a11y, "", plan.uses.a11y ? ['assertEquals("", String.join(" | ", Ui.seriousA11y(world.driver)));'] : ["// no accessibility checks were recorded in this project"]),
      step("Then", pattern(g.perf, 1, 0), "int ms", ["long loadMs = Ui.loadMs(world.driver);", 'assertTrue(loadMs <= ms, "Page load took " + loadMs + " ms (limit " + ms + " ms)");'])
    );
  }
  const stepsBody = steps.join("\n\n");
  const stepsHead = [
    cfg.runner === "testng" ? "import static org.testng.Assert.*;" : "import static org.junit.jupiter.api.Assertions.*;",
    "",
    "import io.cucumber.java.en.Given;",
    "import io.cucumber.java.en.Then;",
    "import io.cucumber.java.en.When;",
    "import java.util.regex.Pattern;",
    ...(pw
      ? ["import com.microsoft.playwright.Page;", "import com.microsoft.playwright.options.WaitUntilState;", `import ${cfg.support}.Probe;`]
      : ["import java.time.Duration;", "import org.openqa.selenium.support.ui.ExpectedConditions;", "import org.openqa.selenium.support.ui.WebDriverWait;", `import ${cfg.support}.Ui;`]),
    `import ${cfg.support}.Env;`,
    `import ${cfg.support}.Smells;`,
    ...(pw ? [] : ["import org.openqa.selenium.By;"]),
  ].join("\n");
  files.set(
    `${jp(cfg.steps)}/CommonSteps.java`,
    finish(`package ${cfg.steps};

${stepsHead}

/** ${o.language === "en" ? "Reusable steps: the .feature files only combine these sentences." : "Passos reutilizáveis: os arquivos .feature só combinam estas frases."} */
public class CommonSteps {
    private final World world;

    public CommonSteps(World world) {
        this.world = world;
    }

${stepsBody}

    /** "/regex/i" (as written in the feature) → "regex" */
    private static String stripSlashes(String regex) {
        return regex.replaceAll("^/|/[a-z]*$", "");
    }
}
`)
  );
  if (cfg.runner === "testng") {
    files.set(
      `${jp(cfg.root)}/RunCucumberTest.java`,
      `package ${cfg.root};

import io.cucumber.testng.AbstractTestNGCucumberTests;
import io.cucumber.testng.CucumberOptions;

/** Runs every scenario in ${cfg.featuresDir} (glue limited to ${cfg.steps}, so it never mixes with other step definitions). */
@CucumberOptions(
        features = "${cfg.featuresDir}",
        glue = "${cfg.steps}",
        tags = "not @skip",
        plugin = {"pretty", "html:reports/cucumber.html"})
public class RunCucumberTest extends AbstractTestNGCucumberTests {}
`
    );
  } else {
    files.set(
      `${jp(cfg.root)}/RunCucumberTest.java`,
      `package ${cfg.root};

import static io.cucumber.junit.platform.engine.Constants.FILTER_TAGS_PROPERTY_NAME;
import static io.cucumber.junit.platform.engine.Constants.GLUE_PROPERTY_NAME;
import static io.cucumber.junit.platform.engine.Constants.PLUGIN_PROPERTY_NAME;

import org.junit.platform.suite.api.ConfigurationParameter;
import org.junit.platform.suite.api.IncludeEngines;
import org.junit.platform.suite.api.SelectClasspathResource;
import org.junit.platform.suite.api.Suite;

/** Runs every scenario in ${cfg.featuresDir} (glue limited to ${cfg.steps}, so it never mixes with other step definitions). */
@Suite
@IncludeEngines("cucumber")
@SelectClasspathResource("${cfg.featuresClasspath}")
@ConfigurationParameter(key = GLUE_PROPERTY_NAME, value = "${cfg.steps}")
@ConfigurationParameter(key = FILTER_TAGS_PROPERTY_NAME, value = "not @skip")
@ConfigurationParameter(key = PLUGIN_PROPERTY_NAME, value = "pretty, html:reports/cucumber.html")
public class RunCucumberTest {}
`
    );
  }
  return files;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

// ---------------------------------------------------------------- projeto

export function javaProject(plan: Plan, warnings: string[]): Map<string, string> {
  const o = plan.opts;
  const fw = o.framework as JavaFw;
  const files = new Map<string, string>();
  const bdd = o.style === "bdd";
  const fit = plan.fit?.placement ? plan.fit : null;
  resetCfg(fit ? fitCfg(fit, o.runner) : { runner: o.runner });

  if (!fit) files.set("pom.xml", pomXml(plan, fw, bdd));
  files.set(`${jp(cfg.support)}/Env.java`, envJava(plan));
  files.set(`${jp(cfg.support)}/Data.java`, dataJava(cfg.support));
  if (cfg.runner === "junit5") files.set(`${jp(cfg.support)}/Outcome.java`, outcomeJava());
  files.set(`${jp(cfg.support)}/Evidence.java`, evidenceJava());
  files.set(`${jp(cfg.support)}/Smells.java`, smellsJava());
  for (const [p, c] of fw === "playwright-java" ? playwrightSupport(plan) : seleniumSupport(plan)) files.set(p, c);

  if (bdd) {
    for (const [p, c] of bddFiles(plan, fw, warnings)) files.set(p, c);
    // BaseTest não é usado no BDD: os hooks cuidam do navegador
    files.delete(`${jp(cfg.support)}/BaseTest.java`);
    files.delete(`${jp(cfg.support)}/Outcome.java`);
    if (fw === "playwright-java") files.delete(`${jp(cfg.support)}/Auth.java`);
  } else {
    for (const g of plan.groups) {
      const cls = className(g);
      if (o.style === "pom") {
        const r = pomFiles(plan, fw, g, warnings);
        files.set(`${jp(cfg.pages)}/${cls}${cfg.pageSuffix}.java`, r.page);
        files.set(`${jp(cfg.tests)}/${cls}${cfg.testSuffix}.java`, r.test);
      } else {
        files.set(`${jp(cfg.tests)}/${cls}${cfg.testSuffix}.java`, simpleClass(plan, fw, g, warnings));
      }
    }
  }

  if (!fit) files.set(".gitignore", "target/\n.env\n.auth/\nreports/\n.idea/\n*.iml\n");
  if (o.extras.ci && !fit) {
    files.set(
      ".github/workflows/tests.yml",
      ciWorkflow(plan, {
        setup: ["- uses: actions/setup-java@v4", "  with: { distribution: temurin, java-version: 17, cache: maven }"],
        run: "mvn -B test",
        artifact: "reports",
      })
    );
  }
  return files;
}

export function javaRunSteps(plan: Plan): string {
  const L = plan.opts.language === "en";
  const pw = plan.opts.framework === "playwright-java";
  const copy = 'cp .env.example .env` (Windows: `copy .env.example .env`)';
  return [
    `1. JDK 17+ ${L ? "and" : "e"} Maven 3.9+ ${pw ? "" : L ? "and Google Chrome " : "e Google Chrome "}(IntelliJ / VS Code).`,
    `2. \`${copy} — ${L ? "fill in the passwords" : "preencha as senhas"}`,
    `3. \`mvn test\`${plan.opts.style === "bdd" ? "" : " · `mvn test -Dtest=ClassNameTest`"} · ${L ? "watch the browser with" : "ver o navegador:"} \`mvn test -DHEADED=true\``,
    pw
      ? `4. ${L ? "The first run downloads Chromium automatically. Video, screenshots and traces go to" : "Na primeira execução o Chromium é baixado sozinho. Vídeo, prints e traces ficam em"} \`reports/\` (${L ? "open a trace with" : "abrir um trace:"} \`mvn exec:java -e -D exec.mainClass=com.microsoft.playwright.CLI -D exec.args="show-trace reports/traces/<test>.zip"\`).`
      : `4. ${L ? "Selenium Manager downloads the matching ChromeDriver automatically. Prints go to" : "O Selenium Manager baixa o ChromeDriver compatível sozinho. Prints ficam em"} \`reports/\`.`,
  ].join("\n");
}

export function javaStructure(plan: Plan): string {
  const pom = plan.opts.style === "pom";
  return plan.opts.style === "bdd"
    ? `${cfg.featuresDir}/*.feature  ${jp(cfg.steps)}  ${jp(cfg.support)}`
    : `${jp(cfg.tests)}${pom ? "  " + jp(cfg.pages) : ""}  ${jp(cfg.support)}`;
}

// ---------------------------------------------------------------- encaixe no projeto do cliente

const validSuffix = <T extends string>(v: string | undefined, ok: readonly T[], fallback: T): T => ((ok as readonly string[]).includes(v || "") ? (v as T) : fallback);

/** Pacotes e pastas dos arquivos gerados: tudo em um subpacote `autopilot`, ao lado do que o cliente já tem. */
export function fitCfg(fit: ProjectFit, runner: "junit5" | "testng"): Partial<typeof cfg> {
  const base = fit.basePackage || "qa";
  return {
    runner,
    root: `${base}.autopilot`,
    support: `${base}.autopilot.support`,
    steps: `${base}.autopilot.steps`,
    tests: `${fit.testsPackage || base + ".tests"}.autopilot`,
    pages: `${fit.pagesPackage || base + ".pages"}.autopilot`,
    featuresDir: "src/test/resources/autopilot/features",
    featuresClasspath: "autopilot/features",
    testSuffix: validSuffix(fit.testSuffix, ["Test", "Tests", "IT"] as const, "Test"),
    pageSuffix: validSuffix(fit.pageSuffix, ["Page", "PO", "Screen", "PageObject"] as const, "Page"),
  };
}

/** Dependências que o projeto do cliente ainda não tem (não repete as que já existem). */
export function missingDeps(plan: Plan, fit: ProjectFit) {
  const fw = plan.opts.framework as JavaFw;
  const have = new Set(fit.dependencies);
  return javaDeps(plan, fw, plan.opts.style === "bdd").filter((d) => !have.has(`${d.g}:${d.a}`));
}

/** Arquivos de apoio do encaixe: o que mudar no build, variáveis e como rodar. Ficam em `autopilot/`. */
export function javaFitFiles(plan: Plan, tree: { path: string; count: number }[], extra: { env: string; result: string | null; warnings: string[]; migration?: boolean }): Map<string, string> {
  const fit = plan.fit!;
  const en = plan.opts.language === "en";
  const files = new Map<string, string>();
  const missing = missingDeps(plan, fit);
  const gradle = fit.build === "gradle";
  const snippet = gradle
    ? missing.map((d) => `testImplementation '${d.g}:${d.a}:${d.v}'`).join("\n")
    : missing.map((d) => `<dependency>\n    <groupId>${d.g}</groupId>\n    <artifactId>${d.a}</artifactId>\n    <version>${d.v}</version>\n    <scope>test</scope>\n</dependency>`).join("\n");
  files.set(gradle ? "autopilot/dependencies.gradle" : "autopilot/dependencies.xml", snippet ? snippet + "\n" : (en ? "// Nothing to add: your project already has every dependency.\n" : "// Nada a adicionar: seu projeto já tem todas as dependências.\n"));
  files.set("autopilot/env.example", extra.env);
  if (extra.result) files.set("autopilot/RESULTADO.md", extra.result);

  const pw = plan.opts.framework === "playwright-java";
  const bdd = plan.opts.style === "bdd";
  const cmd = gradle
    ? bdd ? "./gradlew test --tests '" + cfg.root + ".RunCucumberTest'" : "./gradlew test --tests '" + cfg.tests + ".*'"
    : bdd ? "mvn test -Dtest=RunCucumberTest" : "mvn test -Dtest='" + cfg.tests + ".*'";
  const folders = [bdd ? `${jp(cfg.steps)}/` : `${jp(cfg.tests)}/`, ...(plan.opts.style === "pom" ? [`${jp(cfg.pages)}/`] : []), `${jp(cfg.support)}/`, ...(bdd ? [`${cfg.featuresDir}/`] : []), "autopilot/"];
  const L = (pt: string, e: string) => (en ? e : pt);
  const doc = `# ${L("Testes do QA Autopilot — encaixe no seu projeto", "QA Autopilot tests — fitted into your project")}

${L("Estes arquivos foram gerados seguindo as convenções que o robô leu no seu projeto:", "These files follow the conventions the robot read in your project:")} **${fit.summary}**.
${L("Nenhum arquivo seu foi alterado: tudo é novo e fica em subpacotes `autopilot` (ou na pasta `autopilot/`). Basta extrair o zip por cima do projeto.", "None of your files were changed: everything is new and lives in `autopilot` sub-packages (or the `autopilot/` folder). Just extract the zip over your project.")}

## ${L("O que foi adicionado", "What was added")}

${folders.map((f) => `- \`${f}\``).join("\n")}

${tree.map((x) => `- ${x.path}: ${x.count} ${L("teste(s)", "test(s)")}`).join("\n")}

## 1. ${L("Dependências", "Dependencies")}

${missing.length ? L(`Adicione ao seu ${gradle ? "build.gradle" : "pom.xml"} (o conteúdo também está em \`autopilot/dependencies.${gradle ? "gradle" : "xml"}\`):`, `Add to your ${gradle ? "build.gradle" : "pom.xml"} (also in \`autopilot/dependencies.${gradle ? "gradle" : "xml"}\`):`) : L("Nada a fazer: seu projeto já tem tudo.", "Nothing to do: your project already has everything.")}

${missing.length ? "```" + (gradle ? "groovy" : "xml") + "\n" + snippet + "\n```" : ""}

## 2. ${L("Variáveis de ambiente", "Environment variables")}

${L("Copie o conteúdo de `autopilot/env.example` para o seu `.env` (ou para as variáveis do CI). Senhas nunca vêm no projeto.", "Copy `autopilot/env.example` into your `.env` (or CI variables). Passwords never ship in the project.")}

## 3. ${L("Como rodar só os testes do Autopilot", "Run only the Autopilot tests")}

\`\`\`
${cmd}
\`\`\`

${pw ? L("Na primeira execução o Playwright baixa o Chromium sozinho.", "On the first run Playwright downloads Chromium by itself.") : L("O Selenium Manager baixa o ChromeDriver compatível sozinho.", "Selenium Manager downloads the matching ChromeDriver by itself.")}
${L("Vídeo, prints e traces ficam em `reports/`. Use `-DHEADED=true` para ver o navegador.", "Video, screenshots and traces go to `reports/`. Use `-DHEADED=true` to watch the browser.")}

## ${L("Observações", "Notes")}

- ${L("Os testes gerados têm o próprio ciclo de vida do navegador (`BaseTest`/`Hooks` dentro de `autopilot/support`) e não dependem das suas classes base. Se quiser usar o driver que você já tem, troque a criação do navegador nessa classe.", "The generated tests manage their own browser lifecycle (`BaseTest`/`Hooks` under `autopilot/support`) and do not depend on your base classes. To reuse your own driver, change the browser creation in that class.")}
${bdd ? `- ${L("O runner (`RunCucumberTest`) usa só os passos do subpacote `autopilot.steps` e os `.feature` de `src/test/resources/autopilot/features`; assim não conflita com seus passos nem entra na sua execução atual.", "The runner (`RunCucumberTest`) only uses steps from `autopilot.steps` and the `.feature` files in `src/test/resources/autopilot/features`; it never clashes with your steps or joins your current run.")}\n` : ""}${extra.migration ? `- ⚠ ${L("O projeto do cliente usa versões mais antigas das bibliotecas: leia `autopilot/MIGRACAO.md` antes de atualizar.", "The client project uses older library versions: read `autopilot/MIGRACAO.md` before upgrading.")}\n` : ""}${fit.warnings.map((w) => `- ⚠ ${w}`).join("\n")}
${extra.warnings.length ? `\n## ${L("Avisos da exportação", "Export warnings")}\n\n${[...new Set(extra.warnings)].map((w) => `- ${w}`).join("\n")}\n` : ""}`;
  files.set("autopilot/INTEGRACAO.md", doc);
  return files;
}
