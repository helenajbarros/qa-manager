import { responsivePy } from "./responsive-helpers";
import { Step } from "./ir";
import { pipSpec } from "./versions";
import { ALL_GEN_NAMES } from "../br-docs";
import { docsPy } from "./doc-gens";
import { Plan, PlannedCase, PlannedGroup, Registry, parseValue, snake, Val } from "./plan";
import { t } from "./i18n";
import { ciWorkflow } from "./ts-common";

const q = (s: string) => JSON.stringify(s).split("\u2028").join("\\u2028").split("\u2029").join("\\u2029");

/** Regex literal JS (/src/flags) → expressão Python. */
function pyRegex(lit: string): string {
  const m = lit.match(/^\/(.*)\/([a-z]*)$/s);
  const src = m ? m[1] : lit;
  return /["\\]$|"/.test(src) ? JSON.stringify(src) : `r"${src}"`;
}

function pyValue(v: Val): string {
  if (v.t === "lit") return q(v.s);
  if (v.t === "cred") return `cred(${q(v.profile)}, ${q(v.field === "usuario" ? "username" : "password")})`;
  if ((ALL_GEN_NAMES as readonly string[]).includes(v.name)) return `data.${v.name}()`;
  return { cpf: "data.cpf()", cnpj: "data.cnpj()", email: "data.unique_email()", user: "data.unique_user()", timestamp: "str(int(time.time() * 1000))" }[v.name as "cpf" | "cnpj" | "email" | "user" | "timestamp"];
}

type Loc = (selector: string, name: string) => string;

export function pyUnsupported(s: Step): string | null {
  return s.k === "raw" ? `código sem equivalente: ${s.code.slice(0, 80)}` : null;
}

function pyStep(plan: Plan, s: Step, loc: Loc, open: (target: string, absolute: boolean, capture?: boolean) => string, warn: (m: string) => void): string[] {
  const v = (raw: string) => pyValue(parseValue(raw, plan.opts, warn));
  switch (s.k) {
    case "watchErrors":
      return ["errors = watch_errors(page)"];
    case "goto":
      return [open(s.target, s.absolute, s.captureStatus)];
    case "click":
      return [`${loc(s.el.selector, s.el.name)}.click()`];
    case "fill":
      return [`${loc(s.el.selector, s.el.name)}.fill(${v(s.value)})`];
    case "select":
      return [`${loc(s.el.selector, s.el.name)}.select_option(${v(s.value)})`];
    case "check":
      return [`${loc(s.el.selector, s.el.name)}.${s.checked ? "check" : "uncheck"}()`];
    case "press":
      return [`${loc(s.el.selector, s.el.name)}.press(${q(s.key)})`];
    case "shot":
      return [`step_shot(${q(s.label)})`];
    case "wait":
      return [`page.wait_for_timeout(${s.ms})`];
    case "waitIdle":
      return ["wait_idle(page)"];
    case "waitUrl":
      return [`page.wait_for_url(re.compile(${pyRegex(s.regex)}))`];
    case "rememberUrl":
      return ["url_before = page.url"];
    case "expectStatusOk":
      return ["assert response is not None and response.status < 400"];
    case "expectTitleSet":
      return ["assert page.title()"];
    case "expectTitle":
      return [`assert page.title() == ${q(s.text)}`];
    case "expectUrl":
      return [`assert re.search(${pyRegex(s.regex)}, page.url)`];
    case "expectUrlSame":
      return ["assert page.url == url_before"];
    case "expectNoErrors":
      return ['assert " | ".join(errors) == ""'];
    case "expectVisible":
      return [`assert ${loc(s.el.selector, s.el.name)}.is_visible() is ${s.visible ? "True" : "False"}`];
    case "expectInvalid":
      return [`assert ${loc(s.el.selector, s.el.name)}.evaluate("el => el.checkValidity()") is False`];
    case "a11yAudit":
      return ["axe_results = Axe().run(page)"];
    case "expectA11y":
      return [
        'serious = [v for v in axe_results.response["violations"] if v["impact"] in ("serious", "critical")]',
        'assert not serious, " | ".join(f"{v[\'id\']} ({v[\'impact\']})" for v in serious)',
      ];
    case "measurePerf":
      return ["perf = measure_perf(page)"];
    case "expectPerf":
      return [`assert perf["load"] <= ${s.ms}, f"Page load took {perf['load']} ms (limit ${s.ms} ms)"`];
    case "responsive":
      return [`${s.v} = check_responsive(page, ${s.w}, ${s.h})`];
    case "expectResponsive": {
      const all = s.vars.join(" + ");
      return [`assert not (${all}), " | ".join(${all})`];
    }
    case "comment":
      return [`# ${s.text}`];
    case "raw":
      return [`# TODO (no Python equivalent): ${s.code.replace(/\s+/g, " ")}`];
  }
}

const directLoc: Loc = (sel) => `page.locator(${q(sel)}).first`;
const directOpen = (target: string, absolute: boolean, capture?: boolean) => {
  const url = absolute ? q(target) : target === "/" ? "BASE_URL" : `BASE_URL + ${q(target)}`;
  return `${capture ? "response = " : ""}page.goto(${url}, wait_until="domcontentloaded")`;
};

function fnName(title: string, used: Set<string>): string {
  const full = "test_" + snake(title);
  const base = (full.length > 80 ? full.slice(0, 80).replace(/_[^_]*$/, "") : full).replace(/_+$/, "");
  let n = base === "test_" || base === "test_x" ? "test_case" : base;
  for (let i = 2; used.has(n); i++) n = `${base}_${i}`;
  used.add(n);
  return n;
}

function testFn(plan: Plan, c: PlannedCase, name: string, body: string[], pre: string[], L: ReturnType<typeof t>, warnings: string[]): string {
  const unsup = c.recipe.steps.map(pyUnsupported).filter(Boolean) as string[];
  const skip = unsup.length > 0 || c.recipe.multiTab;
  if (skip) warnings.push(`"${c.title}": ${L.skippedNote} (${(unsup[0] || "multi-tab").slice(0, 80)}).`);
  const lines = [
    ...(skip ? [`@pytest.mark.skip(reason=${q(L.skippedNote)})`] : []),
    `def ${name}(page: Page, step_shot: StepShot) -> None:`,
    `    """${c.title.replace(/["\\]/g, "'").replace(/\s+/g, " ")}"""`,
    ...(c.failedNote ? [`    # ⚠ ${L.failedLast}${c.failedNote !== "-" ? ": " + c.failedNote : "."}`] : []),
    ...[...pre, ...body].map((l) => (l ? "    " + l : l)),
  ];
  return lines.join("\n");
}

function header(code: string, local: [string, string[]][] = []): string {
  const has = (re: RegExp) => re.test(code);
  const std = [has(/\bre\./) && "import re", has(/\btime\./) && "import time"].filter(Boolean) as string[];
  const third = [
    has(/pytest\./) && "import pytest",
    has(/\bAxe\(/) && "from axe_playwright_python.sync_playwright import Axe",
    "from playwright.sync_api import Page",
  ].filter(Boolean) as string[];
  const mods = new Map<string, Set<string>>();
  const add = (m: string, n: string) => mods.set(m, (mods.get(m) || new Set<string>()).add(n));
  for (const [m, names] of local) names.forEach((n) => add(m, n));
  if (has(/\bBASE_URL\b/)) add("support.env", "BASE_URL");
  if (has(/\bcred\(/)) add("support.env", "cred");
  if (has(/watch_errors\(/)) add("support.errors", "watch_errors");
  if (has(/wait_idle\(/)) add("support.errors", "wait_idle");
  if (has(/measure_perf\(/)) add("support.perf", "measure_perf");
  if (has(/check_responsive\(/)) add("support.responsive", "check_responsive");
  add("support.evidence", "StepShot");
  const dataImport = has(/\bdata\./) ? ["from support import data"] : [];
  const first = [...mods.entries()]
    .map(([m, names]) => ({ m, line: `from ${m} import ${[...names].sort().join(", ")}` }))
    .concat(dataImport.map((line) => ({ m: "support", line })))
    .sort((x, y) => x.m.localeCompare(y.m))
    .map((x) => x.line);
  return [std.join("\n"), third.sort((x, y) => (x.startsWith("import") === y.startsWith("import") ? x.localeCompare(y) : x.startsWith("import") ? -1 : 1)).join("\n"), first.join("\n")]
    .filter(Boolean)
    .join("\n\n");
}

function simpleModule(plan: Plan, g: PlannedGroup, warnings: string[]): string {
  const L = t(plan.opts.language);
  const used = new Set<string>();
  const fns = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const body = c.recipe.steps.flatMap((s) => pyStep(plan, s, directLoc, directOpen, warn));
    return testFn(plan, c, fnName(c.title, used), body, [], L, warnings);
  });
  const code = fns.join("\n\n\n");
  return `${header(code)}\n\n\n${code}\n`;
}

function pomModule(plan: Plan, g: PlannedGroup, warnings: string[]): { page: string; module: string } {
  const L = t(plan.opts.language);
  const cls = g.slug.split("_").map((p) => p[0]?.toUpperCase() + p.slice(1)).join("") + "Page";
  const varName = `${g.slug}_page`;
  const reg = new Registry(snake);
  for (const c of g.cases) if (!c.recipe.multiTab) for (const s of c.recipe.steps) if ("el" in s) reg.nameFor(s.el.selector, s.el.name);
  const used = new Set<string>();
  const fns = g.cases.map((c) => {
    const warn = (m: string) => warnings.push(`"${c.title}": ${m}`);
    const pom = !c.recipe.multiTab;
    const loc: Loc = pom ? (sel) => `${varName}.${reg.nameFor(sel, "")}` : directLoc;
    const open = pom
      ? (target: string, absolute: boolean, capture?: boolean) => `${capture ? "response = " : ""}${varName}.open(${q(target)}${absolute ? ", absolute=True" : ""})`
      : directOpen;
    const body = c.recipe.steps.flatMap((s) => pyStep(plan, s, loc, open, warn));
    return testFn(plan, c, fnName(c.title, used), body, pom ? [`${varName} = ${cls}(page)`] : [], L, warnings);
  });
  const code = fns.join("\n\n\n");
  const props = reg
    .entries()
    .map(([name, sel]) => `    @property\n    def ${name}(self) -> Locator:\n        return self.page.locator(${q(sel)}).first`)
    .join("\n\n");
  const page = `from playwright.sync_api import ${props ? "Locator, " : ""}Page, Response

from support.env import BASE_URL


class ${cls}:
    """${L.pomDoc(g.name)}"""

    def __init__(self, page: Page) -> None:
        self.page = page

    def open(self, path: str, absolute: bool = False) -> Response | None:
        url = path if absolute else BASE_URL + ("" if path == "/" else path)
        return self.page.goto(url, wait_until="domcontentloaded")
${props ? "\n" + props + "\n" : ""}`;
  return { page, module: `${header(code, [[`pages.${g.slug}_page`, [cls]]])}\n\n\n${code}\n` };
}

export function pythonProject(plan: Plan, warnings: string[]): Map<string, string> {
  const o = plan.opts;
  const L = t(o.language);
  const e = plan.env;
  const files = new Map<string, string>();

  for (const g of plan.groups) {
    const dir = g.noSession ? "no_session" : g.slug;
    if (o.style === "pom") {
      const r = pomModule(plan, g, warnings);
      files.set(`pages/${g.slug}_page.py`, r.page);
      files.set(`tests/${dir}/test_${g.slug}.py`, r.module);
    } else {
      files.set(`tests/${dir}/test_${g.slug}.py`, simpleModule(plan, g, warnings));
    }
  }
  if (o.style === "pom") files.set("pages/__init__.py", "");
  files.set("support/__init__.py", "");

  files.set(
    "support/env.py",
    `import os

from dotenv import load_dotenv

load_dotenv()

BASE_URL = os.getenv("BASE_URL", ${q(plan.baseUrl)}).rstrip("/")
LOGIN_URL = os.getenv("LOGIN_URL", ${q(plan.loginUrl)})
DEFAULT_PROFILE = os.getenv(${q(e.defaultProfile)}, ${q(plan.mainProfile)})

PREFIX = ${q(e.prefix)}
FIELD = {"username": ${q(e.userField)}, "password": ${q(e.passField)}}


def cred(profile: str, field: str) -> str:
    """Reads a profile credential from the environment: cred("admin", "password")."""
    name = "".join(c if c.isalnum() else "_" for c in profile.upper())
    key = "_".join(p for p in (PREFIX, name, FIELD[field]) if p)
    value = os.getenv(key)
    if not value:
        raise RuntimeError(f"Set {key} in the .env file")
    return value
`
  );
  files.set(
    "support/data.py",
    `"""Test data that changes on every run (avoids "already registered")."""

import random
import string


def _rnd(n: int = 8) -> str:
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


def _check_digit(nums: list[int], weights: list[int]) -> int:
    rest = sum(d * w for d, w in zip(nums, weights, strict=True)) % 11
    return 0 if rest < 2 else 11 - rest


def cpf() -> str:
    base = [random.randint(0, 9) for _ in range(9)]
    d1 = _check_digit(base, [10, 9, 8, 7, 6, 5, 4, 3, 2])
    d2 = _check_digit([*base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
    s = "".join(map(str, [*base, d1, d2]))
    return f"{s[:3]}.{s[3:6]}.{s[6:9]}-{s[9:]}"


def cnpj() -> str:
    base = [random.randint(0, 9) for _ in range(8)] + [0, 0, 0, 1]
    d1 = _check_digit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    d2 = _check_digit([*base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    s = "".join(map(str, [*base, d1, d2]))
    return f"{s[:2]}.{s[2:5]}.{s[5:8]}/{s[8:12]}-{s[12:]}"


def unique_email() -> str:
    return f"qa.{_rnd()}@example.com"


def unique_user() -> str:
    return f"qa_{_rnd()}"${docsPy()}`
  );
  files.set(
    "support/errors.py",
    `import contextlib

from playwright.sync_api import Page


def watch_errors(page: Page) -> list[str]:
    """${L.errorsDoc}"""
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(f"JS error: {e}"))

    def on_response(r) -> None:  # noqa: ANN001
        api = r.request.resource_type in ("xhr", "fetch")
        if r.status >= 500 or (r.status >= 400 and r.status not in (401, 403) and api):
            errors.append(f"HTTP {r.status} at {r.url}")

    page.on("response", on_response)
    return errors


def wait_idle(page: Page) -> None:
    with contextlib.suppress(Exception):
        page.wait_for_load_state("networkidle")
`
  );
  if (plan.uses.responsive) files.set("support/responsive.py", responsivePy());
  files.set(
    "support/perf.py",
    `from playwright.sync_api import Page


def measure_perf(page: Page) -> dict:
    """Page load timings in ms (Navigation Timing API)."""
    page.wait_for_load_state("load")
    return page.evaluate(
        """() => {
            const n = performance.getEntriesByType('navigation')[0];
            if (!n) return { ttfb: 0, domContentLoaded: 0, load: 0, transferKB: 0 };
            return {
                ttfb: Math.round(n.responseStart),
                domContentLoaded: Math.round(n.domContentLoadedEventEnd),
                load: Math.round(n.loadEventEnd),
                transferKB: Math.round((n.transferSize || 0) / 1024),
            };
        }"""
    )
`
  );
  files.set(
    "support/evidence.py",
    `import re
from collections.abc import Callable

StepShot = Callable[[str], None]


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60] or "step"
`
  );
  files.set(
    "conftest.py",
    `import os
from collections.abc import Callable
from pathlib import Path

import pytest
from playwright.sync_api import Playwright

from support.env import BASE_URL, DEFAULT_PROFILE, LOGIN_URL, cred
from support.evidence import slug

STORAGE = ".auth/user.json"


@pytest.fixture(scope="session", autouse=True)
def auth_state(playwright: Playwright, browser_type_launch_args: dict) -> None:
    """${L.authDoc}"""
    try:
        username = cred(DEFAULT_PROFILE, "username")
        password = cred(DEFAULT_PROFILE, "password")
    except RuntimeError:
        return  # ${L.authNoCreds}
    browser = playwright.chromium.launch(**browser_type_launch_args)
    context = browser.new_context(base_url=BASE_URL)
    page = context.new_page()
    page.goto(LOGIN_URL)
    page.locator(
        'input:not([type]), input[type="text"], input[type="email"], input[type="tel"]'
    ).first.fill(username)
    field = page.locator('input[type="password"]').first
    field.fill(password)
    field.press("Enter")
    try:
        page.wait_for_load_state("networkidle")
    except Exception:
        pass
    Path(".auth").mkdir(exist_ok=True)
    context.storage_state(path=STORAGE)
    browser.close()


@pytest.fixture
def browser_context_args(browser_context_args: dict, request: pytest.FixtureRequest) -> dict:
    args = {**browser_context_args, "base_url": BASE_URL, "viewport": {"width": 1920, "height": 1080}}
    if "no_session" not in str(request.fspath) and os.path.exists(STORAGE):
        args["storage_state"] = STORAGE
${o.extras.evidence ? '    args["record_video_dir"] = "reports/videos"\n' : ""}    return args


@pytest.fixture
def step_shot(page, request: pytest.FixtureRequest) -> Callable[[str], None]:
    """${L.stepShotDoc}"""
    folder = Path("reports/screens") / slug(request.node.name)
    counter = {"n": 0}

    def shoot(label: str) -> None:
        counter["n"] += 1
        folder.mkdir(parents=True, exist_ok=True)
        try:
            page.screenshot(path=str(folder / f"{counter['n']:02d}-{slug(label)}.png"), full_page=True)
        except Exception:
            pass  # ${L.stepShotSkip}

    return shoot
`
  );
  files.set(
    "pytest.ini",
    `[pytest]
pythonpath = .
testpaths = tests
addopts = --browser chromium --tracing retain-on-failure --screenshot only-on-failure${o.extras.evidence ? " --video on" : ""} --output reports/artifacts --reruns 0
`.replace(" --reruns 0", "")
  );
  files.set("requirements.txt", `pytest${pipSpec("pytest")}\npytest-playwright${pipSpec("pytest-playwright")}\npython-dotenv>=1.0\n${plan.uses.a11y ? "axe-playwright-python>=0.1.4\n" : ""}${o.quality ? "ruff>=0.6\n" : ""}`);
  if (o.quality) {
    files.set("pyproject.toml", `[tool.ruff]\nline-length = 100\ntarget-version = "py310"\n\n[tool.ruff.lint]\nselect = ["E", "F", "I", "B"]\nignore = ["E501"]\n`);
  }
  files.set(".gitignore", ".env\n.auth/\nreports/\n__pycache__/\n.venv/\n.pytest_cache/\n.ruff_cache/\n");
  if (o.extras.ci) {
    files.set(
      ".github/workflows/tests.yml",
      ciWorkflow(plan, {
        setup: ["- uses: actions/setup-python@v5", "  with: { python-version: '3.12' }", "- run: pip install -r requirements.txt", "- run: playwright install --with-deps chromium", ...(o.quality ? ["- run: ruff check ."] : [])],
        run: "pytest",
        artifact: "reports",
      })
    );
  }
  return files;
}
