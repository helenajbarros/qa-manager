/**
 * Receita neutra (IR): converte o script da plataforma (JS Playwright) em uma
 * lista de passos independente de ferramenta. Cada exportador (Playwright,
 * Cypress, Python, BDD…) lê esta lista, em vez de re-interpretar texto.
 *
 * O que o parser não reconhece vira passo "raw" (preservado como veio) —
 * assim nada some em silêncio; exportadores que não sabem lidar com "raw"
 * deixam um TODO e registram um aviso.
 */

export interface Target {
  /** seletor no formato da plataforma (CSS, role=…, text="…") */
  selector: string;
  /** nome legível (ex.: "email", "Salvar") */
  name: string;
}

export type Step =
  | { k: "watchErrors" }
  | { k: "goto"; target: string; absolute: boolean; captureStatus?: boolean }
  | { k: "click"; el: Target }
  | { k: "fill"; el: Target; value: string }
  | { k: "select"; el: Target; value: string }
  | { k: "check"; el: Target; checked: boolean }
  | { k: "press"; el: Target; key: string }
  | { k: "shot"; label: string }
  | { k: "wait"; ms: number }
  | { k: "waitIdle" }
  | { k: "waitUrl"; regex: string }
  | { k: "rememberUrl" }
  | { k: "expectStatusOk" }
  | { k: "expectTitleSet" }
  | { k: "expectTitle"; text: string }
  | { k: "expectUrl"; regex: string }
  | { k: "expectUrlSame" }
  | { k: "expectNoErrors" }
  | { k: "expectVisible"; el: Target; visible: boolean }
  | { k: "expectInvalid"; el: Target }
  | { k: "a11yAudit" }
  | { k: "expectA11y" }
  | { k: "measurePerf" }
  | { k: "expectPerf"; ms: number }
  | { k: "responsive"; v: string; w: number; h: number }
  | { k: "expectResponsive"; vars: string[] }
  | { k: "comment"; text: string }
  | { k: "raw"; code: string; cy?: CyLift };

/**
 * Passos do robô que não têm linha equivalente simples em outras ferramentas, mas que o exportador Cypress sabe
 * reescrever (campo pelo rótulo, janela aberta, texto na tela, tabela…). Só o Cypress lê isto; os demais continuam vendo "raw".
 */
export type CyLift =
  | { t: "fillLabel"; label: string; value: string }
  | { t: "modal"; msg: string }
  | { t: "textVisible"; src: string; msg: string }
  | { t: "textAbsent"; src: string; msg: string }
  | { t: "confirm" }
  | { t: "noErrors"; msg: string }
  | { t: "urlMatch"; regex: string; msg: string }
  | { t: "smellsStart" }
  | { t: "smell"; re: string; msg: string }
  | { t: "smellsEnd" }
  | { t: "table" }
  | { t: "titleContains"; text: string }
  | { t: "denied"; field: string; url?: string; alert: string }
  | { t: "comment"; text: string }
  | { t: "skip" };

export interface Recipe {
  steps: Step[];
  /** o script usa mais de uma aba/janela */
  multiTab: boolean;
  rawCount: number;
}

// ---------- literais de string JS ----------

const STR = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;

function unquote(lit: string): string {
  if (lit.startsWith('"')) return JSON.parse(lit);
  const inner = lit.slice(1, -1);
  return inner.replace(/\\(.)/g, (_m, c) => ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[c] ?? c);
}

const re = (src: string) => new RegExp("^\\s*" + src + "\\s*$");

const R = {
  prelude1: re(String.raw`const __erros = \[\];`),
  prelude2: re(String.raw`page\.on\('pageerror'.*`),
  prelude3: re(String.raw`page\.on\('response'.*`),
  gotoResp: re(String.raw`const __resp = await page\.goto\((.+?), \{ waitUntil: 'domcontentloaded' \}\);`),
  goto: re(String.raw`await page\.goto\((.+?)(?:, \{[^}]*\})?\);`),
  click: re(String.raw`await page\.click\((${STR})\);`),
  clickLoc: re(String.raw`await page\.locator\((${STR})\)\.first\(\)\.click\(\);`),
  fill: re(String.raw`await page\.fill\((${STR}), (${STR})\);`),
  fillLoc: re(String.raw`await page\.locator\((${STR})\)\.first\(\)\.fill\((${STR})\);`),
  select: re(String.raw`await page\.selectOption\((${STR}), (${STR})\);`),
  selectLoc: re(String.raw`await page\.locator\((${STR})\)\.first\(\)\.selectOption\((${STR})\);`),
  check: re(String.raw`await page\.check\((${STR})\);`),
  checkLoc: re(String.raw`await page\.locator\((${STR})\)\.first\(\)\.check\(\);`),
  uncheck: re(String.raw`await page\.uncheck\((${STR})\);`),
  press: re(String.raw`await page\.press\((${STR}), (${STR})\);`),
  shot: re(String.raw`await stepShot\((${STR})\);`),
  wait: re(String.raw`await page\.waitForTimeout\((\d+)\);(?:\s*//.*)?`),
  idle: re(String.raw`await page\.waitForLoadState\('networkidle'\)(?:\.catch\(\(\) => \{\}\))?;`),
  domLoaded: re(String.raw`await page\.waitForLoadState\('domcontentloaded'\);`),
  waitUrl: re(String.raw`await page\.waitForURL\((\/.*\/[a-z]*)\);`),
  remember: re(String.raw`const __antes = page\.url\(\);`),
  statusOk: re(String.raw`expect\(__resp && __resp\.status\(\) < 400(?:\)\.toBeTruthy\(\);| \? '' : .*\)\.toBe\(''\);)`),
  titleSet: re(String.raw`expect\(await page\.title\(\)\)\.toBeTruthy\(\);`),
  title: re(String.raw`expect\(await page\.title\(\)\)\.toBe\((${STR})\);`),
  urlRe: re(String.raw`expect\(page\.url\(\)\)\.toMatch\((\/.*\/[a-z]*)\);`),
  urlSame: re(String.raw`expect\(page\.url\(\)\)\.toBe\(__antes\);`),
  noErrors: re(String.raw`expect\(__erros\.join\(' \| '\)\)\.toBe\(''\);`),
  visible: re(String.raw`expect\(await page\.locator\((${STR})\)\.first\(\)\.isVisible\(\)\)\.toBe\((true|false)\);`),
  absent: re(String.raw`expect\(await page\.locator\((${STR})\)\.count\(\)\)\.toBe\(0\);`),
  invalid: re(String.raw`expect\(await page\.locator\((${STR})\)\.first\(\)\.evaluate\(\(el\) => el\.checkValidity\(\)\)\)\.toBe\(false\);`),
  a11yAudit: re(String.raw`const __a11y = await auditA11y\(\);`),
  a11yExpect: re(String.raw`expect\(__a11y\.join\(' \| '\)\)\.toBe\(''\);`),
  perfMeasure: re(String.raw`const __perf = await measurePerf\(\);`),
  perfExpect: re(String.raw`expect\(__perf\.load <= (\d+) \? '' : .*\)\.toBe\(''\);`),
  respAudit: re(String.raw`const (__resp\d+) = await auditResponsive\((\d+), (\d+)\);`),
  respExpect: re(String.raw`expect\(\[((?:\.\.\.__resp\d+(?:, )?)+)\]\.join\(' \| '\)\)\.toBe\(''\);`),
  comment: /^\s*\/\/(.*)$/,
  // ---- padrões que só o exportador Cypress reescreve (CyLift) ----
  liftFillLabel: re(String.raw`await page\.getByLabel\((${STR})\)\.or\(page\.locator\((${STR})\)\)\.first\(\)\.fill\((${STR})\);`),
  liftModal: re(String.raw`await expect\(page\.locator\('\[role=dialog\], dialog, \.modal, \[class\*=modal i\]'\)\.first\(\), (${STR})\)\.toBeVisible\(\);`),
  liftConfirm: re(String.raw`await page\.getByRole\('button', \{ name: \/\^\(confirmar\|sim\|ok\|excluir\|apagar\|remover\|anular\|enviar\)\/i \}\)\.last\(\)\.click\(\);`),
  liftTextStart: re(String.raw`\{ let __ok = await page\.getByText\(new RegExp\((${STR}), 'i'\)\)\.first\(\)\.isVisible\(\)\.catch\(\(\) => false\);`),
  liftTextRetry: re(String.raw`if \(!__ok\) \{ await page\.waitForTimeout\(\d+\);.*`),
  liftTextWhy: re(String.raw`if \(!__ok\) \{ const __seen = .*?expect\(__ok, (${STR}) \+.*`),
  liftTextEnd: re(String.raw`else expect\(__ok\)\.toBe\(true\); \}`),
  liftTextAbsent: re(String.raw`expect\(await page\.getByText\(new RegExp\((${STR}), 'i'\)\)\.count\(\), (${STR})\)\.toBe\(0\);`),
  liftNoErrors: re(String.raw`expect\(__erros\.join\(' \| '\), (${STR})\)\.toBe\(''\);`),
  liftUrl: re(String.raw`expect\(page\.url\(\), (${STR})\)\.toMatch\((\/.*\/[a-z]*)\);`),
  liftSmellsStart: re(String.raw`const __t = await page\.evaluate\(\(\) => document\.body \? document\.body\.innerText : ''\);`),
  liftSmellsInit: re(String.raw`const __achados = \[\];`),
  liftSmell: re(String.raw`if \((\/.*\/[a-z]*)\.test\(__t\)\) __achados\.push\((${STR})\);`),
  liftSmellsEnd: re(String.raw`expect\(__achados\.join\(' \| '\)\)\.toBe\(''\);`),
  liftTable: re(String.raw`const __achados = await page\.evaluate\(.*\);`),
  liftTableEnd: re(String.raw`expect\(__achados\.map\(\(a\) => a\.message\)\.join\(' \| '\)\)\.toBe\(''\);`),
  liftTitle: re(String.raw`expect\(await page\.title\(\)\)\.toContain\((${STR})\);`),
  liftDenied: re(String.raw`const __negado = \(await page\.locator\((${STR})\)\.first\(\)\.isVisible\(\)\)(?: \|\| page\.url\(\)\.includes\((${STR})\))? \|\| \(await page\.locator\((${STR})\)\.count\(\)\) > 0;`),
  liftDeniedEnd: re(String.raw`expect\(__negado\)\.toBe\(true\);`),
  liftBrace: /^\s*[{}]\s*$/,
  liftOpenShot: /^\s*await stepShot\('[^']*$/,
  liftNumbered: /^\s*\d+\.\s+\S/,
};

/** Reconhece uma linha do script que o Cypress sabe reescrever. `state.text` guarda o bloco "texto na tela" em andamento. */
function liftLine(line: string, state: { text?: { t: "textVisible"; src: string; msg: string } }): CyLift | null {
  let m: RegExpMatchArray | null;
  if ((m = line.match(R.liftFillLabel))) return { t: "fillLabel", label: unquote(m[1]), value: unquote(m[3]) };
  if ((m = line.match(R.liftModal))) return { t: "modal", msg: unquote(m[1]) };
  if (R.liftConfirm.test(line)) return { t: "confirm" };
  if ((m = line.match(R.liftTextStart))) {
    state.text = { t: "textVisible", src: unquote(m[1]), msg: "O texto esperado não apareceu na tela" };
    return state.text;
  }
  if (R.liftTextRetry.test(line) || R.liftTextEnd.test(line)) return { t: "skip" };
  if ((m = line.match(R.liftTextWhy))) {
    if (state.text) state.text.msg = unquote(m[1]);
    return { t: "skip" };
  }
  if ((m = line.match(R.liftTextAbsent))) return { t: "textAbsent", src: unquote(m[1]), msg: unquote(m[2]) };
  if ((m = line.match(R.liftNoErrors))) return { t: "noErrors", msg: unquote(m[1]) };
  if ((m = line.match(R.liftUrl))) return { t: "urlMatch", regex: m[2], msg: unquote(m[1]) };
  if (R.liftSmellsStart.test(line)) return { t: "smellsStart" };
  if (R.liftSmellsInit.test(line)) return { t: "skip" };
  if ((m = line.match(R.liftSmell))) return { t: "smell", re: m[1], msg: unquote(m[2]) };
  if (R.liftSmellsEnd.test(line)) return { t: "smellsEnd" };
  if (R.liftTable.test(line)) return { t: "table" };
  if (R.liftTableEnd.test(line)) return { t: "skip" };
  if ((m = line.match(R.liftTitle))) return { t: "titleContains", text: unquote(m[1]) };
  if ((m = line.match(R.liftDenied))) return { t: "denied", field: unquote(m[1]), url: m[2] ? unquote(m[2]) : undefined, alert: unquote(m[3]) };
  if (R.liftDeniedEnd.test(line) || R.liftBrace.test(line)) return { t: "skip" };
  if (R.liftOpenShot.test(line)) return { t: "comment", text: line.trim().replace(/^await stepShot\('/, "") };
  if (R.liftNumbered.test(line)) return { t: "comment", text: line.trim() };
  return null;
}

// ---------- nomes legíveis para elementos ----------

export function elementName(selector: string): string {
  let m = selector.match(/^role=\w+\[name="(.*)"\]$/);
  if (m) return m[1];
  m = selector.match(/^text="(.*)"$/);
  if (m) return m[1];
  m = selector.match(/\[(?:data-testid|data-test|data-cy|data-qa|name|id|aria-label|placeholder)="([^"]+)"\]/);
  if (m) return m[1];
  m = selector.match(/^#([\w-]+)$/);
  if (m) return m[1];
  m = selector.match(/^\.([\w-]+)$/);
  if (m) return m[1];
  return selector.replace(/[^\wÀ-ſ ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "elemento";
}

/** Seletor que só existe no Playwright (não vira CSS puro). */
export function isPlaywrightOnly(sel: string): boolean {
  return isPlaywrightOnlySelector(sel);
}

export function isPlaywrightOnlySelector(sel: string): boolean {
  return /^(role|text|xpath)=/.test(sel) || /:has-text\(|>>/.test(sel);
}

// ---------- parser ----------

export function parseScript(script: string): Recipe {
  const steps: Step[] = [];
  const lines = script.split(/\r?\n/);
  const target = (sel: string): Target => ({ selector: sel, name: elementName(sel) });
  let rawCount = 0;
  let multiTab = false;
  let preludeSeen = 0;

  const liftState: { text?: { t: "textVisible"; src: string; msg: string } } = {};
  const raw = (code: string) => {
    rawCount++;
    const cy = liftLine(code, liftState);
    steps.push(cy ? { k: "raw", code, cy } : { k: "raw", code });
  };

  for (const line of lines) {
    if (!line.trim()) continue;
    let m: RegExpMatchArray | null;

    if (R.prelude1.test(line)) { preludeSeen++; continue; }
    if (R.prelude2.test(line) || R.prelude3.test(line)) {
      if (++preludeSeen === 3) steps.push({ k: "watchErrors" });
      continue;
    }

    if (/__novaAba|__aba\d|context\(\)\.waitForEvent\('page'\)|^\s*page = /.test(line)) {
      multiTab = true;
      raw(line.trim());
      continue;
    }

    if ((m = line.match(R.gotoResp)) || (m = line.match(R.goto))) {
      const isResp = R.gotoResp.test(line);
      const expr = m[1].trim();
      const rel = expr.match(new RegExp("^BASE_URL \\+ (" + STR + ")$"));
      if (rel) steps.push({ k: "goto", target: unquote(rel[1]), absolute: false, captureStatus: isResp });
      else if (expr === "BASE_URL") steps.push({ k: "goto", target: "/", absolute: false, captureStatus: isResp });
      else if (new RegExp("^" + STR + "$").test(expr)) steps.push({ k: "goto", target: unquote(expr), absolute: true, captureStatus: isResp });
      else raw(line.trim());
      continue;
    }
    if ((m = line.match(R.click)) || (m = line.match(R.clickLoc))) { steps.push({ k: "click", el: target(unquote(m[1])) }); continue; }
    if ((m = line.match(R.fill)) || (m = line.match(R.fillLoc))) { steps.push({ k: "fill", el: target(unquote(m[1])), value: unquote(m[2]) }); continue; }
    if ((m = line.match(R.select)) || (m = line.match(R.selectLoc))) { steps.push({ k: "select", el: target(unquote(m[1])), value: unquote(m[2]) }); continue; }
    if ((m = line.match(R.check)) || (m = line.match(R.checkLoc))) { steps.push({ k: "check", el: target(unquote(m[1])), checked: true }); continue; }
    if ((m = line.match(R.uncheck))) { steps.push({ k: "check", el: target(unquote(m[1])), checked: false }); continue; }
    if ((m = line.match(R.press))) { steps.push({ k: "press", el: target(unquote(m[1])), key: unquote(m[2]) }); continue; }
    if ((m = line.match(R.shot))) { steps.push({ k: "shot", label: unquote(m[1]) }); continue; }
    if ((m = line.match(R.wait))) { steps.push({ k: "wait", ms: Number(m[1]) }); continue; }
    if (R.idle.test(line) || R.domLoaded.test(line)) { steps.push({ k: "waitIdle" }); continue; }
    if ((m = line.match(R.waitUrl))) { steps.push({ k: "waitUrl", regex: m[1] }); continue; }
    if (R.remember.test(line)) { steps.push({ k: "rememberUrl" }); continue; }
    if (R.statusOk.test(line)) { steps.push({ k: "expectStatusOk" }); continue; }
    if (R.titleSet.test(line)) { steps.push({ k: "expectTitleSet" }); continue; }
    if ((m = line.match(R.title))) { steps.push({ k: "expectTitle", text: unquote(m[1]) }); continue; }
    if ((m = line.match(R.urlRe))) { steps.push({ k: "expectUrl", regex: m[1] }); continue; }
    if (R.urlSame.test(line)) { steps.push({ k: "expectUrlSame" }); continue; }
    if (R.noErrors.test(line)) { steps.push({ k: "expectNoErrors" }); continue; }
    if ((m = line.match(R.visible))) { steps.push({ k: "expectVisible", el: target(unquote(m[1])), visible: m[2] === "true" }); continue; }
    if ((m = line.match(R.absent))) { steps.push({ k: "expectVisible", el: target(unquote(m[1])), visible: false }); continue; }
    if ((m = line.match(R.invalid))) { steps.push({ k: "expectInvalid", el: target(unquote(m[1])) }); continue; }
    if (R.a11yAudit.test(line)) { steps.push({ k: "a11yAudit" }); continue; }
    if (R.a11yExpect.test(line)) { steps.push({ k: "expectA11y" }); continue; }
    if (R.perfMeasure.test(line)) { steps.push({ k: "measurePerf" }); continue; }
    if ((m = line.match(R.perfExpect))) { steps.push({ k: "expectPerf", ms: Number(m[1]) }); continue; }
    if ((m = line.match(R.respAudit))) { steps.push({ k: "responsive", v: m[1].replace(/^_+/, ""), w: Number(m[2]), h: Number(m[3]) }); continue; }
    if ((m = line.match(R.respExpect))) { steps.push({ k: "expectResponsive", vars: [...m[1].matchAll(/__resp\d+/g)].map((x) => x[0].replace(/^_+/, "")) }); continue; }
    if ((m = line.match(R.comment))) { steps.push({ k: "comment", text: m[1].trim() }); continue; }
    raw(line.trim());
  }
  return { steps, multiTab, rawCount };
}
