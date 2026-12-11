import type { PageFinding, FieldSpec } from "./exploratory.service";
import { js } from "./recording-builder.service";
import { fieldKey, inferFieldType, valueForField, withQaTag, FieldRule } from "./test-data.service";
import { relativePath } from "./autopilot-generator.service";

/**
 * Compilador de casos de teste manuais: lê os passos escritos em português ("Preencher o campo CPF",
 * "Clicar em Salvar", resultado esperado "Mensagem 'Cliente salvo' aparece") e os transforma em ações e verificações
 * reais, usando o que o robô aprendeu do sistema (telas, campos, menu). Regra de ouro: NUNCA passar em falso —
 * passo que não entendo vira "precisa de revisão" e o caso não é executado; caso sem nenhuma verificação também não.
 */

export interface Knowledge {
  pages: { path: string; title: string; fields: FieldSpec[] }[];
  menu: { label: string; path: string }[];
}

export interface CompileNote {
  step: number;
  text: string;
  reason: string;
}

export interface CompileResult {
  ok: boolean;
  script: string;
  /** quantas verificações (resultado esperado) o script faz */
  assertions: number;
  /** passos entendidos */
  understood: number;
  /** o que não entendi (impede a execução) */
  notes: CompileNote[];
  /** rodou os passos mas o resultado esperado é texto livre: só confere que não houve erro de tela/API (não prova o resultado) */
  weak?: boolean;
}

const norm = (s: string) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9/ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const STOP = new Set(["o", "a", "os", "as", "de", "do", "da", "dos", "das", "no", "na", "nos", "nas", "um", "uma", "campo", "tela", "pagina", "botao", "link", "menu", "aba", "item", "opcao", "e", "em", "para", "com"]);
const tokens = (s: string) => norm(s).split(" ").filter((t) => t && !STOP.has(t));

/** 0..1 — quanto do texto procurado aparece no candidato (e vice-versa). */
function similarity(wanted: string, candidate: string): number {
  const a = tokens(wanted);
  const b = tokens(candidate);
  if (!a.length || !b.length) return 0;
  if (norm(wanted) === norm(candidate)) return 1;
  const hit = a.filter((t) => b.some((u) => u === t || (t.length > 3 && (u.startsWith(t) || t.startsWith(u))))).length;
  return (hit / a.length) * 0.75 + (hit / b.length) * 0.25;
}

export function buildKnowledge(pages: PageFinding[], baseUrl: string): Knowledge {
  const menu = new Map<string, string>();
  const kp = pages.map((p) => {
    for (const it of p.interactions || []) if (it.kind === "nav" && it.urlAfter) menu.set(it.label, relativePath(it.urlAfter, baseUrl).split("?")[0] || "/");
    const byKey = new Map<string, FieldSpec>();
    for (const f of [...(p.forms || []).flatMap((x) => x.fields), ...(p.fields || [])]) if (f.visible && !byKey.has(f.selector)) byKey.set(f.selector, f);
    return { path: relativePath(p.url, baseUrl).split("?")[0] || "/", title: p.title || "", fields: [...byKey.values()] };
  });
  return { pages: kp, menu: [...menu].map(([label, path]) => ({ label, path })) };
}

const fieldLabels = (f: FieldSpec) => [f.label, f.placeholder, f.ariaLabel, f.name, f.id].filter(Boolean);

function findField(kb: Knowledge, wanted: string, currentPath: string): FieldSpec | null {
  let best: { f: FieldSpec; score: number } | null = null;
  for (const page of kb.pages) {
    for (const f of page.fields) {
      const score = Math.max(0, ...fieldLabels(f).map((l) => similarity(wanted, l))) + (page.path === currentPath ? 0.05 : 0);
      if (score >= 0.6 && (!best || score > best.score)) best = { f, score };
    }
  }
  return best?.f ?? null;
}

function findPage(kb: Knowledge, wanted: string): string | null {
  const w = wanted.trim();
  if (/^https?:\/\//i.test(w)) return w;
  if (w.startsWith("/")) return w;
  let best: { path: string; score: number } | null = null;
  const consider = (path: string, text: string, bonus = 0) => {
    const score = similarity(wanted, text) + bonus;
    if (score >= 0.6 && (!best || score > best.score)) best = { path, score };
  };
  for (const m of kb.menu) consider(m.path, m.label, 0.05);
  for (const p of kb.pages) {
    consider(p.path, p.title);
    consider(p.path, p.path.split("/").filter(Boolean).pop() || "");
  }
  return (best as { path: string } | null)?.path ?? null;
}

const q = (s: string) => js(s);
const QUOTED = /["“”']([^"“”']{1,120})["“”']/;
const unq = (s: string) => s.replace(/^["“”']|["“”']$/g, "").trim();

/** Campo pelo rótulo: getByLabel (rótulo associado) OU o primeiro campo logo depois de um <label> com esse texto (rótulo solto, comum em formulários). */
const byLabel = (label: string) => {
  const clean = label.replace(/[*:]+\s*$/g, "").trim();
  const xp = `xpath=//label[contains(normalize-space(.), ${JSON.stringify(clean)})]/following::*[self::input or self::textarea or self::select][1]`;
  return `page.getByLabel(${q(label)}).or(page.locator(${q(xp)})).first()`;
};

/** Botão/link dentro da linha (tr, li, card…) mais próxima que contém o texto — para editar/excluir SÓ aquele item. */
const inRow = (label: string, rowText: string) => {
  const t = JSON.stringify(rowText);
  const l = JSON.stringify(label);
  const row = `ancestor::*[self::tr or self::li or contains(@class,"card") or contains(@class,"row") or contains(@class,"item")][1][contains(normalize-space(.), ${t})]`;
  const xp = `xpath=//*[self::button or self::a or @role="button"][contains(normalize-space(.), ${l}) or contains(@title, ${l}) or contains(@aria-label, ${l})][${row}]`;
  return `page.locator(${q(xp)}).first()`;
};

/** Seletor para botão/link/aba pelo texto visível. */
const clickable = (label: string) => `button:has-text(${JSON.stringify(label)}), a:has-text(${JSON.stringify(label)}), [role="button"]:has-text(${JSON.stringify(label)}), [role="tab"]:has-text(${JSON.stringify(label)}), [role="menuitem"]:has-text(${JSON.stringify(label)}), input[type="submit"][value=${JSON.stringify(label)}]`;

/** Ações que alteram ou apagam um item existente: só podem agir em itens que levam a tag do robô. */
export const DESTRUCTIVE_LABEL = /\b(editar|alterar|atualizar|excluir|apagar|remover|deletar|anular|inativar|desativar|renomear|arquivar|cancelar (?:inscri|cadastro|edital|startup|v[ií]nculo))/i;

const tagGuard = (rowText: string) =>
  `if (!${JSON.stringify(rowText)}.includes("{{qa_tag}}")) throw new Error("Bloqueado: o robô só edita ou exclui itens com a tag {{qa_tag}} no nome, e este item (" + ${JSON.stringify(rowText)} + ") não tem.");`;

const LOGIN_STEP = /\b(fazer|realizar|efetuar)?\s*login\b|\bentrar no sistema\b|\bautentic/i;

interface Ctx {
  kb: Knowledge;
  rules: Map<string, FieldRule>;
  baseUrl: string;
  path: string;
  /** último e-mail preenchido (a caixa que o robô lê depois) */
  email?: string;
  mailVar?: boolean;
}

function valueFor(f: FieldSpec | null, given: string | undefined, rules: Map<string, FieldRule>, wantedLabel = ""): string {
  const label = [wantedLabel, f ? [f.name, f.id, f.ariaLabel, f.label, f.placeholder].join(" ") : ""].join(" ");
  if (given && !/^v[aá]lid[oa]s?$/i.test(given.trim())) return withQaTag(label, unq(given));
  if (!f) return withQaTag(label, "Teste QA");
  const type = inferFieldType([f.name, f.id, f.ariaLabel, f.label, f.placeholder].join(" "), f.type);
  return withQaTag(label, valueForField(rules, fieldKey(f), type, f.type));
}

/** Um passo de ação → linhas de script (ou motivo de não entender). */
function compileAction(text: string, c: Ctx): { lines: string[]; reason?: string; info?: string } {
  const a = text.trim().replace(/\.$/, "");
  const n = norm(a);
  let m: RegExpMatchArray | null;

  if (LOGIN_STEP.test(a) && !/\bcom\b/i.test(a)) return { lines: [], info: "login automático: o robô já entra antes do teste" };

  // e-mail descartável: ler o código / abrir o link recebido
  const mailbox = () => JSON.stringify(c.email || "{{email_descartavel}}");
  if (/\b(le\w*|obt\w+|peg\w+|busc\w+|consult\w+|recuper\w+|copi\w+|verific\w+|abr\w+|acess\w+)\b.*\b(c[oó]digo|token|pin)\b.*\b(e-?mail|caixa|inbox|yopmail|ursa)\b/i.test(a)) {
    c.mailVar = true;
    return { lines: [`const __email = await lerEmail(${mailbox()}, 90000);`, "const __codigo = __email.codigo;", "expect(__codigo.length > 0).toBe(true);"] };
  }
  if (/\b(clic\w+|abr\w+|acess\w+|segu\w+)\b.*\blink\b.*\b(e-?mail|confirma\w+|verifica\w+|ativa\w+|recupera\w+)\b/i.test(a)) {
    return { lines: [`const __mail = await lerEmail(${mailbox()}, 90000);`, "const __link = __mail.links.find((l) => /confirm|verif|ativ|valid|reset|senha|token|recover/i.test(l));", "expect(!!__link).toBe(true);", "await page.goto(__link, { waitUntil: 'domcontentloaded' });", "await page.waitForLoadState('networkidle').catch(() => {});"] };
  }
  m = a.match(/^(?:inform\w+|digit\w+|preench\w+|insir\w+|colar|cole)\s+(?:o\s+)?(?:c[oó]digo|token|pin)(?:\s+(?:recebido|enviado|do e-?mail|por e-?mail))*(?:\s+(?:no|em)\s+(?:o\s+)?(?:campo\s+)?["“']?(.+?)["”']?)?$/i);
  if (m) {
    if (!c.mailVar) return { lines: [], reason: "antes de informar o código, inclua o passo “Ler o código recebido por e-mail”" };
    const f = findField(c.kb, m[1] || "código", c.path);
    if (f) return { lines: [`await page.fill(${q(f.selector)}, __codigo);`] };
    return { lines: [`await ${byLabel(m[1] || "código")}.fill(__codigo);`], info: "campo localizado pelo rótulo na hora de executar" };
  }

  // selecionar opção "X" no campo "Y"
  m = a.match(/^selecion\w+\s+(?:a opc[aã]o\s+|o valor\s+)?["“']?(.+?)["”']?\s+(?:em|no|na|do|da)\s+(?:o\s+|a\s+)?(?:campo\s+)?["“']?(.+?)["”']?$/i);
  if (m) {
    const f = findField(c.kb, m[2], c.path);
    if (f) return { lines: [`await page.selectOption(${q(f.selector)}, ${q(unq(m[1]))});`] };
    return { lines: [`await ${byLabel(unq(m[2]))}.selectOption(${q(unq(m[1]))});`] };
  }

  // marcar / desmarcar / aceitar
  m = a.match(/^(marc\w+|desmarc\w+|aceit\w+)\s+(?:o\s+|a\s+)?(?:checkbox\s+|op[cç][aã]o\s+|termos?\s+)?["“']?(.+?)["”']?$/i);
  if (m && !/^(marc\w+)\s+(?:como|que)\b/i.test(a)) {
    const un = /^desmarc/i.test(m[1]);
    const f = findField(c.kb, m[2], c.path);
    const sel = f ? q(f.selector) : null;
    if (sel) return { lines: [un ? `await page.uncheck(${sel});` : `await page.check(${sel});`] };
    return { lines: [`await ${byLabel(unq(m[2]))}.${un ? "uncheck" : "check"}();`] };
  }

  // preencher / digitar / informar
  m = a.match(/^(?:preench\w+|digit\w+|inform\w+|insir\w+|escrev\w+|cadastr\w+)\s+(?:o\s+|a\s+|os\s+|as\s+)?(?:campo\s+)?(.+?)(?:\s+(?:com|como|:|=)\s+(.+))?$/i);
  if (m && !/\b(todos|dados|formul[aá]rio)\b/i.test(m[1])) {
    const wanted = unq(m[1]);
    const f = findField(c.kb, wanted, c.path);
    const value = valueFor(f, m[2], c.rules, wanted);
    if (/@|\{\{\s*email_descartavel\s*\}\}/.test(value) && !/senha|password/i.test(wanted)) c.email = value;
    if (f) return { lines: [`await page.fill(${q(f.selector)}, ${q(value)});`] };
    return { lines: [`await ${byLabel(wanted)}.fill(${q(value)});`], info: `campo "${wanted}" localizado pelo rótulo na hora de executar` };
  }

  // clicar dentro da linha de um item: "Clicar em Editar na linha QA-AUTO Módulo A"
  m = a.match(/^(?:clic\w+|pression\w+|apert\w+|toc\w+)\s+(?:em|no|na|sobre)?\s*(?:o\s+|a\s+)?(?:bot[aã]o\s+|[ií]cone\s+)?["“']?(.+?)["”']?\s+(?:na|da|do|no)\s+(?:linha|item|registro|card|cart[aã]o)\s+(?:de\s+|do\s+|da\s+)?["“']?(.+?)["”']?$/i);
  if (m) {
    const lines: string[] = [];
    if (DESTRUCTIVE_LABEL.test(m[1])) lines.push(tagGuard(unq(m[2])));
    return { lines: [...lines, `await ${inRow(unq(m[1]), unq(m[2]))}.click();`, "await page.waitForLoadState('networkidle').catch(() => {});"] };
  }

  // clicar
  m = a.match(/^(?:clic\w+|pression\w+|apert\w+|toc\w+|seleccion\w+|selecion\w+|escolh\w+)\s+(?:em|no|na|sobre)?\s*(?:o\s+|a\s+)?(?:bot[aã]o\s+|link\s+|menu\s+|aba\s+|item\s+|op[cç][aã]o\s+)?["“']?(.+?)["”']?$/i);
  if (m) {
    const label = unq(m[1]);
    const duo = label.split(/\s+e\s+/i);
    if (duo.length === 2 && duo.every((x) => x.trim().split(/\s+/).length <= 2)) {
      return { lines: duo.flatMap((x) => [`await page.locator(${q(clickable(x.trim()))}).first().click();`, "await page.waitForLoadState('networkidle').catch(() => {});"]) };
    }
    if (DESTRUCTIVE_LABEL.test(label)) return { lines: [`await ${inRow(label, "{{qa_tag}}")}.click();`, "await page.waitForLoadState('networkidle').catch(() => {});"], info: "só age em linha com a tag do robô" };
    return { lines: [`await page.locator(${q(clickable(label))}).first().click();`, "await page.waitForLoadState('networkidle').catch(() => {});"] };
  }

  // confirmar (janela de confirmação): clica no botão de confirmar/sim/excluir da janela aberta
  if (/^(confirm\w+|dar ok|responder sim|clicar sim)(\s+(a\s+|o\s+)?(exclus[aã]o|anula[cç][aã]o|remo[cç][aã]o|a[cç][aã]o|opera[cç][aã]o|envio|cancelamento|v[ií]nculo)(\s+.*)?)?$/i.test(a) || /^confirm\w+$/i.test(a)) {
    return { lines: ["await page.getByRole('button', { name: /^(confirmar|sim|ok|excluir|apagar|remover|anular|enviar)/i }).last().click();", "await page.waitForLoadState('networkidle').catch(() => {});"], info: "botão de confirmação localizado na hora de executar" };
  }

  // acessar / abrir / ir para
  m = a.match(/^(?:acess\w+|abr\w+|v[aá]|ir|naveg\w+|entr\w+)\s+(?:para\s+|na\s+|no\s+|a\s+|o\s+|em\s+|at[eé]\s+)?(?:tela\s+|p[aá]gina\s+|m[oó]dulo\s+|menu\s+|url\s+|sistema\s+)?(?:de\s+|do\s+|da\s+)?["“']?(.+?)["”']?$/i);
  if (m) {
    const target = unq(m[1]).replace(/\s+(?:no|na|pelo|pela)\s+menu(?:\s+lateral)?$/i, "").trim();
    if (/^(sistema|in[ií]cio|inicial|home|p[aá]gina inicial)$/i.test(target) || n === "acessar o sistema") {
      c.path = "/";
      return { lines: ["await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });", "await page.waitForLoadState('networkidle').catch(() => {});"] };
    }
    const path = findPage(c.kb, target);
    if (!path) return { lines: [], reason: `não achei a tela "${target}" no mapa do sistema (rode o Autopilot para aprender as telas, ou use o caminho, ex.: /clientes)` };
    c.path = /^https?:/i.test(path) ? relativePath(path, c.baseUrl) : path;
    const dest = /^https?:/i.test(path) ? q(path) : `BASE_URL + ${q(path)}`;
    return { lines: [`await page.goto(${dest}, { waitUntil: 'domcontentloaded' });`, "await page.waitForLoadState('networkidle').catch(() => {});"] };
  }

  // "Deixar campo X em branco / vazio"
  m = a.match(/^(?:deix\w+|limp\w+|apag\w+)\s+(?:o\s+)?(?:campo\s+)?["“']?(.+?)["”']?\s+(?:em branco|vazio|limpo)$/i);
  if (m) {
    const f = findField(c.kb, unq(m[1]), c.path);
    if (f) return { lines: [`await page.fill(${q(f.selector)}, '');`] };
    return { lines: [`await ${byLabel(unq(m[1]))}.fill('');`], info: "campo localizado pelo rótulo na hora de executar" };
  }

  // janela citada ("Modal Upload"): só confere que há uma janela aberta
  if (/^(modal|janela|popup|di[aá]logo)\b/i.test(a) && a.split(/\s+/).length <= 3) {
    return { lines: ["await expect(page.locator('[role=dialog], dialog, .modal, [class*=modal i]').first(), 'A janela (modal) esperada não abriu').toBeVisible();"], info: "confere que a janela abriu" };
  }

  // palavra solta que é nome de botão ("Salvar", "Excluir", "Prosseguir e Voltar"): clica
  const BARE = /^(salvar|editar|excluir|remover|renomear|buscar|pesquisar|avan[cç]ar|voltar|prosseguir|cancelar|enviar|download|baixar|inserir|criar|adicionar|novo|nova|fechar|compartilhar|lista|grade|detalhes|anular)(?:\s+[\wÀ-ú]+){0,3}$/i;
  if (BARE.test(a) && !/^(inserir|criar|adicionar)\s+\S+\s+\S+\s+\S+/i.test(a)) {
    const labels = a.split(/\s+e\s+/i).map((x) => x.trim()).filter(Boolean);
    const lines: string[] = [];
    for (const l of labels) lines.push(DESTRUCTIVE_LABEL.test(l) ? `await ${inRow(unq(l), "{{qa_tag}}")}.click();` : `await page.locator(${q(clickable(unq(l)))}).first().click();`, "await page.waitForLoadState('networkidle').catch(() => {});");
    return { lines, info: "interpretei como clique no botão com esse nome" };
  }

  // passos de observação ("Verificar…", "Observar…", "Localizar…"): não há o que clicar; a conferência fica a cargo do resultado esperado
  if (/^(observ\w+|verific\w+|valid\w+|visualiz\w+|confer\w+|localiz\w+|posicion\w+|analis\w+|notar)\b/i.test(a)) {
    return { lines: [], info: "passo de observação (nada a executar)" };
  }

  // nome solto de um elemento da tela ("Documento", "Lista e Grade"): clica no texto (nunca em ações que apagam/alteram: essas exigem o item com a tag)
  if (/^[A-ZÀ-Ú][\wÀ-ú-]*(?:\s+(?:e\s+)?[\wÀ-ú-]+){0,2}$/.test(a) && !DESTRUCTIVE_LABEL.test(a) && !/^(sair|logout|entrar|login)$/i.test(a)) {
    return { lines: [`await page.locator(${q(clickable(a))}).first().click();`, "await page.waitForLoadState('networkidle').catch(() => {});"], info: "interpretei como clique no texto com esse nome" };
  }

  // aguardar N segundos
  m = a.match(/^aguard\w+.*?(\d+)\s*(?:s\b|seg)/i);
  if (m) return { lines: [`await page.waitForTimeout(${Math.min(30, Number(m[1])) * 1000});`] };

  return { lines: [], reason: "não reconheci este passo (use verbos como Acessar, Clicar em, Preencher, Selecionar, Marcar)" };
}

/** Texto citado → expressão que ignora acento, maiúscula e diferença entre hífen/espaço ("Pré-cadastrar usuário" casa com "Pré cadastrar Usuario"). */
export function looseTextRegex(text: string): string {
  const cls: Record<string, string> = { a: "[aàáâãä]", e: "[eèéêë]", i: "[iìíîï]", o: "[oòóôõö]", u: "[uùúûü]", c: "[cç]", n: "[nñ]" };
  const src = text
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim()
    .split(/[\s\-–—]+/)
    .filter(Boolean)
    .map((w) => w.split("").map((ch) => cls[ch.toLowerCase()] || ch.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")).join(""))
    .join("[\\s\\-]*");
  return src;
}

/** Resultado esperado → verificações. */
function compileExpectation(text: string, c: Ctx): { lines: string[]; count: number } {
  const t = (text || "").trim();
  if (!t) return { lines: [], count: 0 };
  const lines: string[] = [];
  let count = 0;
  const why = q(`Resultado esperado não ocorreu: ${t.replace(/[\r\n]+/g, " ").slice(0, 160)}`);
  const negative = /\bn[aã]o\s+(?:\w+\s+){0,2}(?:aparec\w+|exib\w+|mostr\w+|ver|exist\w+)/i.test(t) || /\b(some|desaparec\w+|oculto)\b/i.test(t);
  const quoted = t.match(QUOTED);
  if (quoted) {
    // `text=Foo` (sem aspas) = contém o texto, sem diferenciar maiúsculas — `text="Foo"` exigiria o texto INTEIRO do elemento ("Foo." não casaria)
    const loose = `page.getByText(new RegExp(${q(looseTextRegex(quoted[1]))}, 'i'))`;
    if (negative) lines.push(`expect(await ${loose}.count(), ${why}).toBe(0);`);
    else lines.push(
      "await page.waitForTimeout(800);",
      `{ let __ok = await ${loose}.first().isVisible().catch(() => false);`,
      `if (!__ok) { await page.waitForTimeout(3000); __ok = await ${loose}.first().isVisible().catch(() => false); }`,
      `if (!__ok) { const __seen = await page.evaluate(() => Array.from(document.querySelectorAll('[role=dialog], dialog, [class*=modal i], [class*=drawer i], h1, h2, h3')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).map((e) => (e.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 50)).filter(Boolean).slice(0, 6).join(' | ')).catch(() => ''); expect(__ok, ${why} + ' — Na tela apareciam estes títulos/janelas: ' + (__seen || '(nenhum)')).toBe(true); }`,
      `else expect(__ok).toBe(true); }`
    );
    count++;
  }
  const redirect = t.match(/\b(?:redirecion\w+|abre|abrir|leva|levar|navega\w*|direciona\w*|vai)\s+(?:o usu[aá]rio\s+)?(?:para|a|à)\s+(?:a\s+)?(?:tela\s+|p[aá]gina\s+)?["“']?([^"”',.;]+)/i);
  if (redirect) {
    const dest = findPage(c.kb, redirect[1].trim());
    if (dest && !/^https?:/i.test(dest)) {
      const re = dest.split("?")[0].replace(/[.*+?^${}()|\\/[\]]/g, "\\$&");
      lines.push("await page.waitForLoadState('networkidle').catch(() => {});", `expect(page.url(), ${why}).toMatch(/${re}/);`);
      count++;
    }
  }
  if (/\b(sem\s+erros?|sucesso|com sucesso|n[aã]o\s+(?:h[aá]|ocorre|d[aá])\s+erro)\b/i.test(t) && !negative) {
    lines.push(`expect(__erros.join(' | '), ${q(`Houve erro na tela ao concluir (esperado: ${t.replace(/[\r\n]+/g, " ").slice(0, 120)})`)}).toBe('');`);
    count++;
  }
  return { lines, count };
}

const PRELUDE = [
  "const __erros = [];",
  "page.on('pageerror', (e) => { __erros.push('Erro JS: ' + e.message); });",
  "page.on('response', (r) => { if (r.status() >= 500 || (r.status() >= 400 && r.status() !== 401 && r.status() !== 403 && (r.request().resourceType() === 'xhr' || r.request().resourceType() === 'fetch'))) { __erros.push('HTTP ' + r.status() + ' em ' + r.url()); } });",
];

/**
 * Passos escritos "tudo numa linha" ("1. Navegar ate Documentos; 2. Clicar no documento") viram vários passos.
 * Também tira a numeração do começo ("3- Clicar em Cancelar") e ignora as marcações "— Início do cenário —".
 */
export function splitCompound(action: string): string[] {
  const text = String(action || "").replace(/_x000d_/gi, "").replace(/\r/g, "").trim();
  if (!text || /^[—–-]+\s*in[ií]cio do cen[aá]rio/i.test(text)) return [];
  const parts = text
    .split(/(?:^|[\s;])\d{1,2}\s*[.\-)]\s+(?=\S)|;\s+|\s>>\s+(?:>>\s+)?|\s+>\s+/)
    .map((x) => x.replace(/^\d{1,2}\s*[.\-)]\s+/, "").trim().replace(/[;,]$/, "").trim())
    .filter(Boolean);
  return parts.length ? parts : [text];
}

export function compileCase(
  tc: { title: string; steps: unknown; startPath?: string | null },
  kb: Knowledge,
  rules: Map<string, FieldRule>,
  baseUrl: string
): CompileResult {
  const rawSteps = (Array.isArray(tc.steps) ? tc.steps : []) as { action?: string; expected?: string }[];
  // um passo com vários passos dentro vira vários; o resultado esperado fica no último
  const steps: { action?: string; expected?: string }[] = [];
  for (const rs of rawSteps) {
    if (/^resultado esperado do cen[aá]rio completo$/i.test(String(rs.action || "").trim())) { steps.push(rs); continue; }
    const parts = splitCompound(String(rs.action || ""));
    parts.forEach((a, k) => steps.push({ action: a, expected: k === parts.length - 1 ? rs.expected : "" }));
  }
  const notes: CompileNote[] = [];
  const c: Ctx = { kb, rules, baseUrl, path: tc.startPath || "/" };
  const body: string[] = [];
  let assertions = 0;
  let understood = 0;
  let navigated = false;

  steps.forEach((s, i) => {
    const action = String(s.action || "").trim();
    if (!action) return;
    if (/^resultado esperado do cen[aá]rio completo$/i.test(action)) {
      const e = compileExpectation(s.expected || "", c);
      if (e.lines.length) body.push("// Resultado esperado do cenário", ...e.lines);
      assertions += e.count;
      return;
    }
    const r = compileAction(action, c);
    if (r.reason) {
      notes.push({ step: i + 1, text: action, reason: r.reason });
      return;
    }
    understood++;
    if (r.lines.some((l) => l.includes("page.goto"))) navigated = true;
    body.push(`// Passo ${i + 1}: ${action.replace(/[\r\n]+/g, " ").slice(0, 120)}`, ...r.lines);
    body.push(`await stepShot(${q(`Passo ${i + 1}: ${action}`.slice(0, 100))});`);
    const e = compileExpectation(s.expected || "", c);
    if (e.lines.length) body.push(...e.lines);
    assertions += e.count;
  });

  if (!steps.length) notes.push({ step: 0, text: tc.title, reason: "o caso não tem passos" });
  if (assertions === 0 && !notes.length) notes.push({ step: 0, text: tc.title, reason: 'nenhum resultado esperado verificável (ex.: Mensagem "Salvo com sucesso" aparece, ou: abre a tela de Clientes). Sem isso o teste passaria em falso' });

  const head = [...PRELUDE];
  if (!navigated) head.push(tc.startPath ? `await page.goto(BASE_URL + ${q(tc.startPath)}, { waitUntil: 'domcontentloaded' });` : "await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });", "await page.waitForLoadState('networkidle').catch(() => {});");
  const script = [...head, ...body, "expect(__erros.join(' | ')).toBe('');"].join("\n");
  // todos os passos entendidos, só falta um resultado esperado verificável: roda assim mesmo (e avisa que a conferência é fraca)
  const onlyNoExpect = notes.length === 1 && notes[0].step === 0 && /nenhum resultado esperado verific/.test(notes[0].reason) && understood > 0;
  if (onlyNoExpect) return { ok: true, weak: true, script, assertions: 0, understood, notes: [] };
  return { ok: notes.length === 0 && assertions > 0, script, assertions, understood, notes };
}

/** Assinatura dos passos: quando mudam, o robô recompila. */
export function stepsHash(steps: unknown): string {
  const raw = "v3|" + JSON.stringify(steps || []); // v2: verificações com mensagem de erro legível — recompila scripts antigos
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
