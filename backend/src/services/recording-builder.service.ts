import type { RecordedAction } from "./recorder.service";

/**
 * Transforma a lista de ações capturadas pelo Agente Gravador (cliques,
 * preenchimentos, seleções, navegação — ver recorder.service.ts) num caso de
 * teste estruturado: passos em português pra exibir na tela, e um
 * automationScript no MESMO contrato usado pelos outros scripts do
 * sistema (corpo puro, com page/expect/BASE_URL/stepShot já disponíveis
 * no escopo).
 */

export interface ParsedRecordedStep {
  action: string;
  expected: string;
}

export interface BuiltTestCase {
  steps: ParsedRecordedStep[];
  automationScript: string;
  /** Avisos pra mostrar na tela de revisão (ex.: seletores frágeis). */
  warnings: string[];
}

// JSON.stringify gera um literal de texto sempre válido em JavaScript —
// inclusive com aspas, barras invertidas e quebras de linha (um campo de
// texto multilinha gravado quebrava o script com o escape antigo).
// U+2028/2029 são válidos em JSON mas não em JS antigo, então escapamos.
export function js(value: string): string {
  return JSON.stringify(value ?? "")
    .split(String.fromCharCode(0x2028)).join("\\u2028")
    .split(String.fromCharCode(0x2029)).join("\\u2029");
}

const FRAGILE_TAG = " [Revisar seletor]";

function shorten(s: string, max = 60): string {
  const clean = (s || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

function targetName(a: RecordedAction): string {
  return shorten(a.label || a.selector || "elemento");
}

function humanize(a: RecordedAction): ParsedRecordedStep {
  const flag = a.fragile ? FRAGILE_TAG : "";
  switch (a.type) {
    case "goto":
      return { action: `Acessar ${a.url}`, expected: "Página carregada" };
    case "navigated":
      return { action: `Aguardar a página ${shorten(a.url || "", 80)}`, expected: "Página carregada" };
    case "click":
      return { action: `Clicar em "${targetName(a)}"${flag}`, expected: "Ação realizada" };
    case "fill": {
      const shown = a.secret ? "••••••••" : shorten(a.value || "", 80);
      return { action: `Preencher "${targetName(a)}" com "${shown}"${flag}`, expected: "Campo preenchido" };
    }
    case "select": {
      const shown = shorten(a.optionLabel || a.value || "", 80);
      return { action: `Selecionar "${shown}" em "${targetName(a)}"${flag}`, expected: "Opção selecionada" };
    }
    case "check":
      return {
        action: `${a.value === "true" ? "Marcar" : "Desmarcar"} "${targetName(a)}"${flag}`,
        expected: a.value === "true" ? "Caixa marcada" : "Caixa desmarcada",
      };
    case "press":
      return { action: `Pressionar ${a.value || "Enter"} em "${targetName(a)}"${flag}`, expected: "Ação realizada" };
    case "part":
      return { action: `▶ Parte: ${shorten(a.label || "", 80)}`, expected: "Início da parte" };
    case "newtab":
      return { action: "Abrir nova aba e passar a usá-la", expected: "Nova aba carregada" };
    case "tabclosed":
      return { action: "Fechar a aba e voltar para a anterior", expected: "Aba anterior ativa" };
    default:
      return { action: "Ação", expected: "" };
  }
}

// Troca a URL literal gravada por BASE_URL + caminho, quando possível —
// assim o script continua funcionando mesmo se a URL do ambiente mudar
// (ex: homologação → produção).
function gotoCommand(url: string, baseUrl?: string): string {
  if (baseUrl && url.startsWith(baseUrl)) {
    const rest = url.slice(baseUrl.length);
    return rest ? `await page.goto(BASE_URL + ${js(rest)});` : `await page.goto(BASE_URL);`;
  }
  return `await page.goto(${js(url)});`;
}

// ---- URL → expressão regular -------------------------------------------
// Partes que mudam a cada execução (ids numéricos, UUIDs, hashes longos)
// viram "qualquer coisa", pra não fazer o teste depender de um registro
// específico do banco.

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
}

function isDynamicSegment(seg: string): boolean {
  return (
    /^\d+$/.test(seg) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) ||
    /^[0-9a-f]{16,}$/i.test(seg)
  );
}

function pathPattern(path: string): string {
  return path
    .split("/")
    .map((seg) => (isDynamicSegment(seg) ? "[^/?#]+" : escapeRegex(seg)))
    .join("\\/");
}

/** Devolve o literal de regex (ex.: /^https?:\/\/[^/]+\/bugs\/[^/?#]+$/) ou null. */
export function urlToRegexLiteral(rawUrl: string): string | null {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  const hash = u.hash ? u.hash.slice(1) : "";
  const tail = hash ? `(?:\\?[^#]*)?#${pathPattern(hash)}` : `(?:[?#].*)?`;
  return `/^https?:\\/\\/[^/]+${pathPattern(u.pathname)}${tail}$/`;
}

function isRootPath(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (u.pathname === "/" || u.pathname === "") && !u.hash;
  } catch {
    return false;
  }
}

function waitForUrlCommand(url: string): string {
  const re = isRootPath(url) ? null : urlToRegexLiteral(url);
  return re ? `await page.waitForURL(${re});` : `await page.waitForLoadState('domcontentloaded');`;
}

function actionToCommand(a: RecordedAction, baseUrl?: string): string {
  const sel = js(a.selector || "");
  switch (a.type) {
    case "goto":
      return gotoCommand(a.url || "", baseUrl);
    case "navigated":
      return waitForUrlCommand(a.url || "");
    case "click":
      return `await page.click(${sel});`;
    case "fill":
      return `await page.fill(${sel}, ${js(a.value || "")});`;
    case "select":
      return `await page.selectOption(${sel}, ${js(a.value || "")});`;
    case "check":
      return a.value === "true" ? `await page.check(${sel});` : `await page.uncheck(${sel});`;
    case "press":
      return `await page.press(${sel}, ${js(a.value || "Enter")});`;
    case "part":
      return `// ===== Parte: ${(a.label || "").replace(/[\r\n]+/g, " ")} =====`;
    case "newtab":
    case "tabclosed":
      return ""; // tratados em buildTestCaseFromActions (precisam do contexto da ação anterior)
    default:
      return "";
  }
}

/** Ritmo: se você demorou ≥1,5s entre duas ações, o script espera quase o mesmo (máx. 5s). */
const PACING_MIN_MS = 1500;
const PACING_MAX_MS = 5000;

export interface BuildOptions {
  pacing?: boolean;
}

/**
 * Divide a gravação em partes (marcadas com "Nova parte"). Cada parte depois
 * da primeira começa com um "ir para" da página onde ela foi marcada, para
 * poder rodar sozinha.
 */
export function splitIntoParts(
  actions: RecordedAction[],
  defaultName = "Parte"
): { name: string; actions: RecordedAction[] }[] {
  const parts: { name: string; actions: RecordedAction[] }[] = [{ name: `${defaultName} 1`, actions: [] }];
  for (const a of actions) {
    if (a.type === "part") {
      const prev = parts[parts.length - 1];
      // marcador logo no começo: só dá o nome à primeira parte
      if (prev.actions.length === 0 && parts.length === 1) {
        prev.name = a.label || prev.name;
        continue;
      }
      const next: { name: string; actions: RecordedAction[] } = { name: a.label || `${defaultName} ${parts.length + 1}`, actions: [] };
      if (a.url && a.url !== "about:blank") next.actions.push({ type: "goto", url: a.url, t: a.t });
      parts.push(next);
    } else {
      parts[parts.length - 1].actions.push(a);
    }
  }
  return parts.filter((x) => x.actions.length > 0);
}

/**
 * Limpa a gravação antes de virar teste:
 *  - remove ações idênticas consecutivas (o navegador às vezes reporta duas vezes);
 *  - de várias navegações seguidas (redirecionamentos), só a última importa —
 *    esperar por uma URL intermediária que já passou travaria o teste;
 *  - de vários preenchimentos seguidos do MESMO campo, vale o último.
 */
export function cleanActions(actions: RecordedAction[]): RecordedAction[] {
  const out: RecordedAction[] = [];
  const same = (x: RecordedAction, y: RecordedAction) => JSON.stringify({ ...x, t: 0 }) === JSON.stringify({ ...y, t: 0 });
  for (const a of actions) {
    const prev = out[out.length - 1];
    if (prev) {
      if (same(prev, a)) continue;
      if (prev.type === "navigated" && a.type === "navigated") {
        out[out.length - 1] = a;
        continue;
      }
      if (prev.type === "fill" && a.type === "fill" && prev.selector === a.selector) {
        out[out.length - 1] = a;
        continue;
      }
    }
    out.push(a);
  }
  return out;
}

export function buildTestCaseFromActions(
  actions: RecordedAction[],
  baseUrl?: string,
  finalTitle?: string,
  finalUrl?: string,
  options: BuildOptions = {}
): BuiltTestCase {
  const cleaned = cleanActions(actions);

  if (cleaned.length === 0) {
    return {
      steps: [{ action: "[Gravação vazia] Nenhuma ação foi capturada", expected: "" }],
      automationScript: "// Nenhuma ação foi gravada.\nexpect(true).toBe(false); // gravação vazia — nada a verificar de verdade",
      warnings: ["Nenhuma ação foi capturada — grave de novo."],
    };
  }

  const steps = cleaned.map(humanize);
  const warnings: string[] = [];

  // Abas: a ação que abre a aba (clique, Enter…) vira "esperar a aba nova enquanto
  // faz a ação"; fechar a aba volta o `page` para a anterior. O script pode
  // reatribuir `page` — ele é um parâmetro comum da função.
  let tabCounter = 0;
  const tabStack: string[] = [];
  const TRIGGERS = ["click", "press", "select", "check"];

  const scriptLines = cleaned.map((a, i) => {
    let command = actionToCommand(a, baseUrl);
    const label = (steps[i]?.action || `Passo ${i + 1}`).slice(0, 100);
    const lines: string[] = [];
    if (a.type === "part") return command;

    if (TRIGGERS.includes(a.type) && cleaned[i + 1]?.type === "newtab") {
      const n = ++tabCounter;
      tabStack.push(`__aba${n}`);
      command = [
        `const __aba${n} = page;`,
        `const [__novaAba${n}] = await Promise.all([page.context().waitForEvent('page'), ${command.replace(/;$/, "")}]);`,
        `await __novaAba${n}.waitForLoadState('domcontentloaded');`,
        `page = __novaAba${n};`,
      ].join("\n");
    } else if (a.type === "newtab") {
      if (TRIGGERS.includes(cleaned[i - 1]?.type)) {
        command = "// (a aba nova já foi aguardada no passo anterior)";
      } else {
        const n = ++tabCounter;
        tabStack.push(`__aba${n}`);
        warnings.push(`Passo ${i + 1}: a aba nova abriu sem uma ação clara antes — confira se o script espera a aba no momento certo.`);
        command = [
          `const __aba${n} = page;`,
          `page = await page.context().waitForEvent('page');`,
          `await page.waitForLoadState('domcontentloaded');`,
        ].join("\n");
      }
    } else if (a.type === "tabclosed") {
      const prev = tabStack.pop();
      command = prev ? `page = ${prev}; // voltou para a aba anterior` : "// (aba fechada — sem aba anterior registrada)";
    }

    if (options.pacing && i > 0 && a.t != null && cleaned[i - 1].t != null) {
      const gap = a.t - (cleaned[i - 1].t as number);
      if (gap >= PACING_MIN_MS) lines.push(`await page.waitForTimeout(${Math.min(gap, PACING_MAX_MS)}); // ritmo da gravação`);
    }
    if (a.fragile) {
      lines.push(`// ⚠ Seletor frágil (depende de texto ou da estrutura da página): prefira pedir um data-testid ao time de desenvolvimento.`);
      warnings.push(`Passo ${i + 1}: seletor frágil em "${targetName(a)}".`);
    }
    if (a.secret) {
      lines.push(`// Campo de senha gravado em texto — use uma senha de TESTE, nunca uma senha real.`);
    }
    lines.push(command, `await stepShot(${js(label)});`);
    return lines.join("\n");
  });

  // Verificação final de VERDADE: confirma que a execução automática
  // termina na MESMA tela (mesma URL e mesmo título) onde você terminou de
  // gravar — pega uma regressão real (ex: um erro que te joga de volta pro
  // login, ou uma tela de erro) em vez de uma checagem vazia que nunca falha.
  const finalChecks: string[] = [];
  const urlRegex = finalUrl && !isRootPath(finalUrl) ? urlToRegexLiteral(finalUrl) : null;
  if (urlRegex) finalChecks.push(`expect(page.url()).toMatch(${urlRegex});`);
  if (finalTitle) finalChecks.push(`expect(await page.title()).toBe(${js(finalTitle)});`);
  if (finalChecks.length === 0) {
    finalChecks.push(`// Não foi possível capturar a tela final durante a gravação — sem verificação automática de destino.`);
    warnings.push("Sem verificação final automática (título/URL não capturados).");
  }

  return {
    steps,
    automationScript: scriptLines.join("\n\n") + "\n\n" + finalChecks.join("\n"),
    warnings,
  };
}
