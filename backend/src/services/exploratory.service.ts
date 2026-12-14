import { installWriteGuard } from "./write-guard";
import { manageOwnData, OwnDataReport } from "./own-data";
import { TABLE_PROBE_SRC, TableIssue } from "./table-probe";
import { chromium, Page, ElementHandle, BrowserContext } from "playwright";
import { DOC_GENERATORS } from "./br-docs";
import { patchContext } from "./browser-compat";
import fs from "fs";
import path from "path";
import { ApiCallError, Interaction, FlowStep, isRiskyLabel, findClickCandidates, isApiFailure, describeLooseFields, findAdvanceButton, fillFieldNow } from "./deep-crawl";
import type { FieldRule } from "./test-data.service";

/**
 * Agente Exploratório — navega sozinho pelo sistema a partir de uma URL
 * inicial, seguindo links do mesmo domínio (BFS), catalogando cada página
 * visitada: título, screenshot, formulários e links encontrados, erros de
 * console/JS e requisições HTTP que falharam (>=400).
 *
 * A interação com formulários (opt-in via "interactWithForms") preenche
 * os campos com dados coerentes com o que o campo parece ser — nome, CPF,
 * CNPJ, telefone, CEP, data de nascimento, endereço etc — inferido pelo
 * name/id/placeholder/label do campo, e não só um texto genérico. Pensado
 * para rodar em ambiente de homologação, onde enviar o formulário de
 * verdade é esperado como parte do teste.
 */

const UPLOADS_DIR = path.join(__dirname, "..", "..", "uploads", "exploratory");

export interface FormInteraction {
  fieldsFilled: number;
  submitted: boolean;
  resultUrl?: string;
  resultTitle?: string;
}

export interface FieldSpec {
  selector: string;
  tag: string;
  type: string; // type do input (text, email, password, checkbox, select…)
  name: string;
  id: string;
  label: string;
  placeholder: string;
  ariaLabel: string;
  required: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  firstOption?: string; // select: primeira opção com valor
  visible: boolean;
}

export interface FormSpec {
  index: number;
  fields: FieldSpec[];
  submitSelector?: string;
  hasPassword: boolean;
}

export interface PageFinding {
  url: string;
  title: string;
  screenshotUrl?: string;
  consoleErrors: string[];
  httpErrors: { url: string; status: number }[];
  formsFound: number;
  linksFound: number;
  formInteractions: FormInteraction[];
  /** estrutura dos formulários (campos, restrições) — usada pelo Autopilot pra gerar testes */
  forms?: FormSpec[];
  /** campos visíveis da tela inteira (inclusive fora de <form>, ex.: assistentes de várias etapas) */
  fields?: FieldSpec[];
  /** tabelas encontradas na tela e problemas de ordenação/busca/paginação */
  tablesFound?: number;
  tableIssues?: TableIssue[];
  /** texto visível da tela (até 6000 caracteres) — usado para achar valores quebrados e para revisão por IA */
  text?: string;
  /** chamadas xhr/fetch que falharam ao carregar a página (4xx/5xx; 401/403 ignorados) */
  apiErrors: ApiCallError[];
  /** regressão completa: menus/abas/botões seguros clicados nesta página */
  interactions?: Interaction[];
  /** regressão completa: botões que NÃO foram clicados por parecerem destrutivos */
  skippedRisky?: string[];
  /** "preencher e avançar": etapas preenchidas e botões de avançar/gravar clicados */
  flow?: FlowStep[];
}

export interface ExploreResult {
  /** telas que o robô tentou abrir a partir dos nomes de menu/telas citados nos casos de teste */
  guided?: { label: string; url?: string; found: boolean; reason?: string }[];
  /** textos de menu/botões que o robô enxergou na tela inicial (ajuda a entender por que um nome citado nos casos não foi achado) */
  seenMenu?: string[];
  /** o que o robô via na hora de ler o menu (endereço, título e começo do texto): ajuda a entender por que não achou as telas */
  guidedNote?: string;
  pages: PageFinding[];
  totalErrors: number;
  authMessage?: string;
}

/** Tira o #âncora e padroniza (http://x e http://x/ são a mesma página) para não visitar duas vezes. */
export function normalizeUrl(u: string): string {
  try {
    const url = new URL(u);
    url.hash = "";
    return url.href;
  } catch {
    return u.split("#")[0];
  }
}

function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

// --- Geradores de dados de teste com formato/checksum válidos, pra não
// esbarrar em validação de campo (CPF/CNPJ com dígito verificador real) ---

function randomDigits(n: number): number[] {
  return Array.from({ length: n }, () => Math.floor(Math.random() * 10));
}

function cpfCheckDigit(digits: number[]): number {
  let sum = 0;
  let weight = digits.length + 1;
  for (const d of digits) {
    sum += d * weight;
    weight--;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function generateCPF(): string {
  const base = randomDigits(9);
  const d1 = cpfCheckDigit(base);
  const d2 = cpfCheckDigit([...base, d1]);
  const s = [...base, d1, d2].join("");
  return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9, 11)}`;
}

function cnpjCheckDigit(digits: number[]): number {
  const allWeights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights = allWeights.slice(allWeights.length - digits.length);
  let sum = 0;
  for (let i = 0; i < digits.length; i++) sum += digits[i] * weights[i];
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function generateCNPJ(): string {
  const base = [...randomDigits(8), 0, 0, 0, 1]; // filial 0001
  const d1 = cnpjCheckDigit(base);
  const d2 = cnpjCheckDigit([...base, d1]);
  const s = [...base, d1, d2].join("");
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12, 14)}`;
}

/**
 * Tenta adivinhar o tipo semântico do campo a partir do name/id/
 * placeholder/aria-label/label associado, e devolve um valor coerente.
 * Retorna null quando não reconhece o campo — nesse caso o chamador cai
 * no preenchimento genérico por `type` do input (email, tel, number...).
 */
function guessValueForField(hint: string): string | null {
  const h = normalize(hint);

  if (/\bcnpj\b/.test(h)) return generateCNPJ();
  if (/\bcpf\b/.test(h)) return generateCPF();
  if (/\brg\b|identidade/.test(h)) return DOC_GENERATORS.rg();
  if (/\bcnh\b|habilitacao/.test(h)) return DOC_GENERATORS.cnh();
  if (/titulo (de )?eleitor/.test(h)) return DOC_GENERATORS.titulo();
  if (/\bpis\b|pasep|\bnit\b/.test(h)) return DOC_GENERATORS.pis();
  if (/renavam/.test(h)) return DOC_GENERATORS.renavam();
  if (/\bplaca\b/.test(h)) return DOC_GENERATORS.placa();
  if (/\bcep\b/.test(h)) return "01310-000";
  if (/celular|whatsapp/.test(h)) return "(11) 98888-7777";
  if (/telefone|\bfone\b(?!.*fax)|\btel\b/.test(h)) return "(11) 3333-4444";
  if (/nascimento|\bdob\b|birth ?date/.test(h)) return "1990-05-15";
  if (/\bbairro\b/.test(h)) return "Centro";
  if (/numero|número/.test(h) && /(endere|address|casa|resid)/.test(h)) return "123";
  if (/complemento/.test(h)) return "Apto 12";
  if (/endereco|endereço|address|logradouro|\brua\b/.test(h)) return "Rua Teste";
  if (/\bcidade\b|\bmunicipio\b|city/.test(h)) return "São Paulo";
  if (/\buf\b|\bestado\b(?!.*civil)|\bstate\b/.test(h)) return "SP";
  if (/sobrenome|last ?name|apelido/.test(h)) return "Teste";
  if (/nome completo|full ?name|razao social|razão social/.test(h)) return "Maria Teste da Silva";
  if (/primeiro nome|first ?name|\bnome\b/.test(h)) return "Maria";
  if (/usuario|username|\blogin\b/.test(h)) return "usuario.teste";
  if (/cargo|profissao|profissão|occupation/.test(h)) return "Analista de Testes";
  if (/empresa|company|fornecedor/.test(h)) return "Empresa Teste LTDA";
  if (/\bidade\b|\bage\b/.test(h)) return "30";
  if (/valor|preco|preço|price|montante/.test(h)) return "100";
  if (/quantidade|\bqty\b|\bqtd\b/.test(h)) return "1";
  if (/cartao|cartão|card ?number/.test(h)) return "4111111111111111";
  if (/cvv|cvc/.test(h)) return "123";
  if (/validade|expiry|expir/.test(h)) return "12/2030";
  if (/mensagem|comentario|comentário|observ|descricao|descrição/.test(h)) {
    return "Mensagem de teste gerada automaticamente pelo Agente Exploratório.";
  }

  return null;
}

interface FieldMeta {
  name: string;
  id: string;
  placeholder: string;
  ariaLabel: string;
  label: string;
  type: string;
  tag: string;
}

async function readFieldMeta(input: ElementHandle): Promise<FieldMeta> {
  return input.evaluate((el: any) => {
    const id = el.id;
    let labelText = "";
    if (id) {
      const escaped = window.CSS && CSS.escape ? CSS.escape(id) : id;
      const label = document.querySelector(`label[for="${escaped}"]`);
      if (label) labelText = (label as HTMLElement).innerText || "";
    }
    if (!labelText) {
      const parentLabel = el.closest("label");
      if (parentLabel) labelText = (parentLabel as HTMLElement).innerText || "";
    }
    return {
      name: el.name || "",
      id: el.id || "",
      placeholder: el.placeholder || "",
      ariaLabel: el.getAttribute("aria-label") || "",
      label: labelText,
      type: (el.type || "").toLowerCase(),
      tag: el.tagName.toLowerCase(),
    };
  });
}

const MAX_FORMS_PER_PAGE = 5;

/**
 * Preenche o conjunto de campos de UM formulário já localizado, com
 * dados coerentes com cada campo (CPF, CNPJ, telefone etc., ou o
 * preenchimento padrão por tipo quando não reconhece o campo).
 */
async function fillFormFields(form: ElementHandle): Promise<number> {
  const inputs = await form.$$("input, textarea, select");
  let fieldsFilled = 0;

  for (const input of inputs) {
    try {
      const meta = await readFieldMeta(input);
      const { tag, type } = meta;

      if (tag === "select") {
        const options = await input.$$eval("option", (opts) =>
          opts.map((o) => (o as HTMLOptionElement).value).filter((v) => v)
        );
        if (options[0]) {
          await input.selectOption(options[0]);
          fieldsFilled++;
        }
        continue;
      }

      if (type === "checkbox" || type === "radio") {
        await input.check();
        fieldsFilled++;
        continue;
      }

      if (["submit", "button", "hidden", "file", "image", "reset"].includes(type)) {
        continue; // esses tipos não recebem valor de texto
      }

      const hint = [meta.name, meta.id, meta.placeholder, meta.ariaLabel, meta.label].join(" ");
      const guessed = guessValueForField(hint);

      if (guessed) {
        await input.fill(guessed);
      } else if (tag === "textarea") {
        await input.fill("Texto de teste gerado automaticamente pelo Agente Exploratório.");
      } else if (type === "email") {
        await input.fill("teste.qa@exemplo.com");
      } else if (type === "password") {
        await input.fill("SenhaTeste123!");
      } else if (type === "number") {
        await input.fill("1");
      } else if (type === "tel") {
        await input.fill("11999999999");
      } else if (type === "url") {
        await input.fill("https://exemplo.com");
      } else if (type === "date") {
        await input.fill("1990-05-15");
      } else {
        await input.fill("Teste QA");
      }
      fieldsFilled++;
    } catch {
      // campo não editável/visível/desabilitado — segue para o próximo
    }
  }

  return fieldsFilled;
}

/**
 * Preenche e envia TODOS os formulários da página (até MAX_FORMS_PER_PAGE),
 * com dados de teste coerentes com cada campo. Só roda quando o usuário
 * liga explicitamente a opção "interactWithForms" — envia os formulários
 * de verdade, então pressupõe ambiente de homologação/QA.
 *
 * Se o envio de um formulário navegar pra outra página, os handles dos
 * formulários restantes (capturados na página antiga) deixam de ser
 * válidos — nesse caso, paramos por ali nessa página; o crawler já vai
 * catalogar a página de destino separadamente, como qualquer outra.
 */
async function interactWithForms(page: Page): Promise<FormInteraction[]> {
  const forms = await page.$$("form");
  if (forms.length === 0) return [];

  const startUrl = page.url();
  const results: FormInteraction[] = [];

  for (let i = 0; i < forms.length && i < MAX_FORMS_PER_PAGE; i++) {
    if (page.url() !== startUrl) {
      // uma submissão anterior já navegou pra outra página — os handles
      // dos formulários restantes (da página antiga) não são mais confiáveis
      break;
    }

    const form = forms[i];
    let fieldsFilled = 0;

    try {
      fieldsFilled = await fillFormFields(form);
    } catch {
      continue; // formulário sumiu/mudou por conta de outra interação na página
    }

    const submitButton = await form
      .$('button[type="submit"], input[type="submit"], button:not([type])')
      .catch(() => null);

    if (!submitButton) {
      results.push({ fieldsFilled, submitted: false });
      continue;
    }

    try {
      await Promise.all([
        page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}),
        submitButton.click({ timeout: 5000 }),
      ]);
    } catch {
      // clique pode falhar se o elemento sumiu por conta de alguma validação —
      // seguimos assim mesmo, o resultado abaixo reflete o estado real
    }

    const resultUrl = page.url();
    let resultTitle = "";
    try {
      resultTitle = await page.title();
    } catch {
      // página pode ter navegado pra fora ou fechado
    }

    results.push({ fieldsFilled, submitted: true, resultUrl, resultTitle });
  }

  return results;
}

export interface AuthConfig {
  loginUrl: string;
  username: string;
  password: string;
  preClickText?: string; // texto de botão/menu a clicar ANTES de procurar o formulário (ex: "Entrar")
}

/**
 * Faz login uma vez, no início da exploração, usando o contexto de
 * browser COMPARTILHADO com o resto do crawl — assim os cookies de
 * sessão persistem nas páginas seguintes (por isso é essencial que o
 * crawler use `context.newPage()`, não `browser.newPage()` isolado, que
 * cria um contexto novo sem cookies a cada chamada).
 *
 * Localiza o primeiro campo de senha do formulário de login e usa o
 * primeiro campo de texto/e-mail antes dele como usuário — não tenta
 * adivinhar por nome de campo, porque aqui a exatidão importa mais.
 */
export interface LoginResult {
  message: string;
  screenshotUrl?: string;
  /** o sistema não tem tela de login (nenhum campo de senha em lugar nenhum): segue como visitante */
  noLoginForm?: boolean;
  /** endereço em que o sistema caiu depois de entrar (ex.: /inicio) */
  landingUrl?: string;
}

async function hasPasswordField(page: Page): Promise<boolean> {
  return page.locator('input[type="password"]:visible').count().then((n) => n > 0).catch(() => false);
}

async function waitForPasswordField(page: Page, timeout: number): Promise<boolean> {
  try {
    await page.waitForSelector('input[type="password"]', { state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
}

/** Clica no botão/link que abre a tela de login (Entrar, Login, Acessar…), se existir. */
async function openLoginTrigger(page: Page): Promise<boolean> {
  for (const t of ["Entrar", "Login", "Acessar", "Fazer login", "Sign in", "Log in", "Área do cliente", "Minha conta"]) {
    const loc = page.locator(`a:has-text("${t}"), button:has-text("${t}"), [role="button"]:has-text("${t}")`).first();
    if ((await loc.count().catch(() => 0)) > 0 && (await loc.isVisible().catch(() => false))) {
      try {
        await loc.click({ timeout: 3000 });
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
        return true;
      } catch {
        /* tenta o próximo texto */
      }
    }
  }
  return false;
}

/**
 * Marca (data-qa-login-submit) o botão que envia o login: visível, perto do campo de senha, com texto de entrar;
 * ignora "mostrar senha", "esqueci a senha", cadastro e login social. Devolve false se não achar nenhum.
 */
export async function markLoginSubmit(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    document.querySelectorAll("[data-qa-login-submit]").forEach((e) => e.removeAttribute("data-qa-login-submit"));
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    };
    const pwd = Array.from(document.querySelectorAll('input[type="password"]')).find(visible);
    if (!pwd) return false;
    const label = (el: Element) => (((el as HTMLElement).innerText || (el as HTMLInputElement).value || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "")).replace(/\s+/g, " ").trim().toLowerCase();
    const BAD = /(mostrar|ocultar|exibir|esconder|show|hide|visibilidade|olho|eye|esqueci|esqueceu|forgot|recuper|cadastr|criar conta|registr|sign up|google|gov\.br|facebook|microsoft|cookie|aceitar|fechar|voltar)/i;
    const GOOD = /^(entrar|login|log in|acessar|sign in|conectar|continuar|prosseguir|enviar|ok|autenticar)\b/i;
    const score = (el: Element) => {
      const l = label(el);
      let sc = 0;
      if (GOOD.test(l)) sc += 5;
      else if (/(entrar|login|acessar|sign in|conectar)/i.test(l)) sc += 3;
      if ((el as HTMLInputElement).type === "submit") sc += 2;
      if (BAD.test(l) && !GOOD.test(l)) sc -= 10;
      if (!l) sc -= 3; // botão sem texto (ícone)
      return sc;
    };
    // do campo de senha para fora: o 1º bloco (form ou contêiner) que tem um botão de entrar de verdade
    let best: Element | null = null;
    let node: Element | null = pwd.closest("form") || pwd.parentElement;
    for (let i = 0; node && i < 8 && !best; i++, node = node.parentElement) {
      const cands = Array.from(node.querySelectorAll("button, input[type=submit], input[type=button], [role=button]"))
        .filter(visible)
        .map((el, idx) => ({ el, sc: score(el), idx }))
        .filter((x) => x.sc > 0)
        .sort((a, b) => b.sc - a.sc || a.idx - b.idx);
      if (cands.length) best = cands[0].el;
    }
    if (!best) return false;
    const scored = [{ el: best }];
    scored[0].el.setAttribute("data-qa-login-submit", "1");
    return true;
  });
}

/** Campos com máscara (CPF, telefone) às vezes descartam o valor do fill(): confere e, se ficou vazio, digita tecla por tecla. */
async function fillRobust(input: import("playwright").ElementHandle, value: string): Promise<void> {
  await input.fill(value);
  const now = await input.inputValue().catch(() => value);
  if (!now) {
    await input.click().catch(() => {});
    await input.type(value, { delay: 30 }).catch(() => {});
  }
}

export async function performLogin(
  context: BrowserContext,
  auth: AuthConfig,
  screenshot?: { dir: string; publicPath: string }
): Promise<LoginResult> {
  const page = await context.newPage();

  async function takeScreenshot(): Promise<string | undefined> {
    if (!screenshot) return undefined;
    try {
      fs.mkdirSync(screenshot.dir, { recursive: true });
      const fileName = `login-${Date.now()}.png`;
      await page.screenshot({ path: path.join(screenshot.dir, fileName), fullPage: true });
      return `${screenshot.publicPath}/${fileName}`;
    } catch {
      return undefined;
    }
  }

  try {
    await page.goto(auth.loginUrl, { waitUntil: "domcontentloaded", timeout: 15000 });

    // Se o formulário de login não fica visível direto na URL informada
    // (ex: precisa clicar em "Entrar" numa página inicial primeiro), clica
    // nesse botão/menu antes de procurar os campos de usuário/senha.
    if (auth.preClickText) {
      try {
        await page.click(`text=${auth.preClickText}`, { timeout: 8000 });
        await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
      } catch {
        return {
          message: `Login não realizado: não encontrei "${auth.preClickText}" pra clicar antes do formulário.`,
          screenshotUrl: await takeScreenshot(),
        };
      }
    }

    // Apps modernos (SPA) desenham a tela de login DEPOIS que o JavaScript roda — esperar, senão parece que não existe.
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    if (!(await waitForPasswordField(page, 6000))) {
      // 1) a página inicial só tem um botão/link "Entrar": clica nele
      if (!auth.preClickText && (await openLoginTrigger(page))) await waitForPasswordField(page, 6000);
    }
    if (!(await hasPasswordField(page))) {
      // 2) caminhos comuns de login no mesmo domínio — e também dentro da subpasta do sistema
      //    (ex.: GitHub Pages: https://usuario.github.io/meu-app/ → /meu-app/login e /meu-app/#/login)
      const here = new URL(auth.loginUrl || page.url());
      const origin = here.origin;
      const sub = here.pathname.replace(/\/[^/]*\.[a-z0-9]+$/i, "").replace(/\/+$/, "");
      const bases = [...new Set([origin, ...(sub ? [origin + sub] : [])])];
      const names = ["/login", "/signin", "/sign-in", "/entrar", "/auth/login", "/users/sign_in", "/account/login"];
      const candidates = [...bases.flatMap((b) => names.map((n) => b + n)), ...bases.flatMap((b) => ["/#/login", "/#/entrar"].map((n) => b + n))];
      for (const target of candidates) {
        try {
          const r = await page.goto(target, { waitUntil: "domcontentloaded", timeout: 8000 });
          if (r && r.status() < 400) {
            await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
            if (await waitForPasswordField(page, 3000)) break;
          }
        } catch {
          /* tenta o próximo */
        }
      }
    }

    const urlBeforeSubmit = page.url();

    // Muitos apps modernos (SPAs em React/Vue, sites estáticos tipo
    // GitHub Pages) não usam uma tag <form> de verdade no login — só
    // <div>/<button> com JavaScript por trás. Se não achar <form>,
    // procura os campos na PÁGINA INTEIRA em vez de desistir.
    const form = await page.$("form");
    const scope = form ?? page;

    const inputs = await scope.$$("input");
    let usernameFilled = false;
    let passwordFilled = false;

    for (const input of inputs) {
      if (!(await input.isVisible().catch(() => false))) continue; // ignora campos ocultos (ex.: armadilha de robô)
      const meta = await readFieldMeta(input);
      if (meta.type === "password") {
        await fillRobust(input, auth.password);
        passwordFilled = true;
      } else if (!usernameFilled && ["text", "email", "tel", "number", ""].includes(meta.type)) {
        await fillRobust(input, auth.username);
        usernameFilled = true;
      }
    }

    if (!usernameFilled || !passwordFilled) {
      if (!(await hasPasswordField(page))) {
        return {
          message: `O sistema não tem tela de login (nenhum campo de senha encontrado em ${auth.loginUrl}, nem clicando em "Entrar" ou abrindo /login): testei como visitante. Se existe um login, informe a URL exata em Projetos → Editar (URL de login). Se não existe, apague o perfil de acesso em Massa de dados.`,
          screenshotUrl: await takeScreenshot(),
          noLoginForm: true,
        };
      }
      return {
        message: form
          ? "Login não realizado: não encontrei os campos de usuário e senha no formulário."
          : `Login não realizado: não apareceu nenhum campo de senha em ${auth.loginUrl}. Esperei a página carregar, tentei clicar em "Entrar"/"Login" e abrir /login. Informe a URL exata da tela de login em Projetos → Editar (URL de login) ou, se o login abre por um botão, o texto dele. Veja o print.`,
        screenshotUrl: await takeScreenshot(),
      };
    }

    // Botão de enviar. Não vale pegar "o primeiro botão": o ícone de olho (mostrar senha), "Esqueci a senha", "Cadastre-se" ou
    // um aviso de cookies costumam vir antes e o login nunca avançaria. Escolhe o botão de ENTRAR perto do campo de senha.
    const marked = await markLoginSubmit(page);
    if (!marked) {
      return {
        message: "Login não realizado: não encontrei um botão de enviar (nem por atributo, nem por texto comum como \"Entrar\"/\"Login\"/\"Acessar\").",
        screenshotUrl: await takeScreenshot(),
      };
    }
    const submitButton = page.locator("[data-qa-login-submit]").first();

    await Promise.all([
      page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {}),
      submitButton.click({ timeout: 5000 }),
    ]);
    // alguns formulários só enviam com Enter (o botão é só enfeite): se nada mudou em 3 s, aperta Enter no campo de senha
    await page.waitForTimeout(3000);
    if (page.url() === urlBeforeSubmit && (await page.$('input[type="password"]').catch(() => null))) {
      await page.locator('input[type="password"]:visible').first().press("Enter").catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    }

    // Preencher e clicar não é prova de que logou de verdade — se a URL
    // não mudou e ainda tem um campo de senha visível na tela, é sinal
    // forte de que continuou na tela de login (credencial errada, ou o
    // formulário rejeitou o envio).
    // Logins feitos por fetch/AJAX navegam um instante DEPOIS do clique (a rede já ficou ociosa): espera a página mudar
    // ou o campo de senha sumir por até 20s (APIs em servidor gratuito/acordando demoram) antes de concluir que o login falhou.
    const hasPwd = () => page.$('input[type="password"]').then((el) => !!el).catch(() => false);
    for (let waited = 0; waited < 20000; waited += 250) {
      if (page.url() !== urlBeforeSubmit || !(await hasPwd())) break;
      await page.waitForTimeout(250);
    }
    await page.waitForLoadState("domcontentloaded", { timeout: 3000 }).catch(() => {});
    const urlAfterSubmit = page.url();
    const stillHasPasswordField = await hasPwd();

    const screenshotUrl = await takeScreenshot();

    if (urlAfterSubmit === urlBeforeSubmit && stillHasPasswordField) {
      // o que o próprio sistema disse (ex.: "Credenciais inválidas") ajuda a separar senha errada de lentidão
      const shown = await page
        .evaluate(() => {
          const sel = "[role=alert], [class*=error i], [class*=erro i], [class*=danger i], [class*=alert i], [class*=toast i], [class*=invalid i]";
          const t = Array.from(document.querySelectorAll(sel))
            .map((e) => ((e as HTMLElement).innerText || "").trim())
            .filter((x) => x && x.length < 140);
          return t[0] || "";
        })
        .catch(() => "");
      return {
        message: `Login provavelmente falhou: a página não mudou e ainda mostra um campo de senha.${shown ? ` O sistema mostrou: "${shown}".` : " O sistema não mostrou mensagem (pode ser lentidão da API: tente de novo)."} Confira o usuário/senha do perfil em Massa de dados. URL: ${urlAfterSubmit}`,
        screenshotUrl,
      };
    }

    // Muitos sistemas guardam o token em sessionStorage, que é POR ABA: ao fechar a aba de login, as outras abas do robô
    // abririam deslogadas (e o robô só veria a tela de login). Copia o sessionStorage para as novas abas da mesma origem.
    try {
      const snap = await page.evaluate(() => ({ origin: location.origin, data: JSON.stringify(Object.assign({}, window.sessionStorage)) }));
      if (snap.data && snap.data !== "{}") {
        await context.addInitScript(
          ({ origin, data }: { origin: string; data: string }) => {
            try {
              if (location.origin !== origin) return;
              const kv = JSON.parse(data) as Record<string, string>;
              for (const k of Object.keys(kv)) if (window.sessionStorage.getItem(k) === null) window.sessionStorage.setItem(k, kv[k]);
            } catch {}
          },
          snap
        );
      }
    } catch {}

    return { message: `Login realizado — sessão iniciada em ${urlAfterSubmit}`, screenshotUrl, landingUrl: urlAfterSubmit };
  } catch (err: any) {
    return { message: `Erro ao tentar logar: ${err.message}`, screenshotUrl: await takeScreenshot() };
  } finally {
    await page.close();
  }
}

/** Lê a estrutura de todos os formulários da página (sem preencher nem enviar nada). */
export async function describeForms(page: Page): Promise<FormSpec[]> {
  return page.evaluate(() => {
    const cssEscape = (v: string) => (window.CSS && CSS.escape ? CSS.escape(v) : v.replace(/"/g, '\\"'));
    const bestSelector = (el: any): string => {
      for (const a of ["data-testid", "data-test", "data-cy", "data-qa"]) {
        const v = el.getAttribute(a);
        if (v) return `[${a}="${v}"]`;
      }
      if (el.id && !/^\d|[:.]|\d{4,}/.test(el.id)) return `[id="${el.id}"]`;
      if (el.name) return `${el.tagName.toLowerCase()}[name="${el.name}"]`;
      const aria = el.getAttribute("aria-label");
      if (aria) return `[aria-label="${aria}"]`;
      if (el.placeholder) return `[placeholder="${el.placeholder}"]`;
      return "";
    };
    const labelOf = (el: any): string => {
      if (el.id) {
        const l = document.querySelector(`label[for="${cssEscape(el.id)}"]`) as HTMLElement | null;
        if (l) return (l.innerText || "").trim();
      }
      const p = el.closest("label") as HTMLElement | null;
      return p ? (p.innerText || "").trim() : "";
    };
    const out: any[] = [];
    Array.from(document.querySelectorAll("form")).slice(0, 8).forEach((form, index) => {
      const fields: any[] = [];
      let hasPassword = false;
      form.querySelectorAll("input, textarea, select").forEach((el: any) => {
        const type = (el.type || "").toLowerCase();
        if (["submit", "button", "hidden", "image", "reset", "file"].includes(type)) return;
        const selector = bestSelector(el);
        if (!selector) return; // sem seletor estável: melhor não gerar teste frágil
        const rect = el.getBoundingClientRect();
        const visible = rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== "hidden";
        if (type === "password") hasPassword = true;
        let firstOption: string | undefined;
        if (el.tagName === "SELECT") {
          const opt = Array.from(el.options as HTMLOptionElement[]).find((o) => o.value);
          firstOption = opt ? opt.value : undefined;
        }
        fields.push({
          selector,
          tag: el.tagName.toLowerCase(),
          type,
          name: el.name || "",
          id: el.id || "",
          label: labelOf(el),
          placeholder: el.placeholder || "",
          ariaLabel: el.getAttribute("aria-label") || "",
          required: !!el.required,
          minLength: el.minLength > 0 ? el.minLength : undefined,
          maxLength: el.maxLength > 0 && el.maxLength < 100000 ? el.maxLength : undefined,
          pattern: el.pattern || undefined,
          firstOption,
          visible,
        });
      });
      const submit = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])') as any;
      // botão sem id/name/aria-label (muito comum): usa o texto visível ("Entrar") ou o value do input
      const submitText = submit ? String(submit.innerText || submit.value || "").trim().replace(/\s+/g, " ") : "";
      const submitSelector = submit
        ? bestSelector(submit) ||
          (submitText
            ? submit.tagName === "INPUT"
              ? `input[type="submit"][value=${JSON.stringify(submitText)}]`
              : `button:has-text(${JSON.stringify(submitText)})`
            : undefined)
        : undefined;
      out.push({ index, fields, submitSelector, hasPassword });
    });
    return out;
  });
}

export async function runExploratoryCrawl(
  startUrl: string,
  opts: {
    maxPages?: number;
    maxDepth?: number;
    fillForms?: boolean;
    auth?: AuthConfig;
    collectStructure?: boolean;
    /** regressão completa: clica em menus/abas/botões seguros e descobre rotas de SPA */
    deep?: boolean;
    maxClicksPerPage?: number;
    /** preenche os campos e clica em Avançar/Próximo/Continuar/Salvar/Enviar (cria dados de teste: só em homologação) */
    fillAndAdvance?: boolean;
    rules?: Map<string, FieldRule>;
    /** em telas de lista, clica em Novo/Criar/Adicionar para abrir o formulário e criar um item (CRUD); devolva false para pular a tela (ex.: módulo desmarcado) */
    canCreate?: (url: string) => boolean;
    /** conferência: preenche, avança e clica, mas gravações no sistema são bloqueadas e simuladas */
    noWrites?: boolean;
    /** devolve true para parar a exploração (rodada cancelada) */
    shouldStop?: () => boolean;
    /** a IA sugeriu um valor e o sistema aceitou (sem erro de API/console e a tela avançou): para guardar na Massa de dados */
    onLearnedValue?: (v: { name?: string; id?: string; label?: string; placeholder?: string; type: string; value: string }) => void;
    /** endereços (caminho) que rodadas anteriores já conheciam: as telas novas são visitadas primeiro */
    knownPaths?: Set<string>;
    /** avanço da exploração: telas visitadas / limite de telas */
    onProgress?: (done: number, total: number, url: string) => void;
    /** exploração por IA: escolhe e ordena o que clicar (só entre o que o robô já achou) */
    aiPlan?: (input: { title: string; path: string; text: string; clicks: { label: string; inMenu: boolean }[] }) => Promise<{ click: number[]; note?: string } | null>;
    /** exploração por IA: sugere valores para campos de texto livre (por posição) */
    aiFill?: (input: { title: string; path: string; fields: { label: string; type: string; required: boolean; options?: string }[] }) => Promise<Record<number, string>>;
    /** tempo máximo total do rastreamento (ms) */
    maxCrawlMs?: number;
    /** testa ordenação, busca e paginação das tabelas (padrão: ligado na regressão completa) */
    tables?: boolean;
    /** nomes de menus/telas citados nos casos de teste: o robô procura cada um pelo texto e clica para descobrir a tela */
    hintLabels?: string[];
    /** devolva true para NÃO visitar a tela (ex.: módulo desmarcado numa rodada só dos módulos marcados) */
    skipUrl?: (url: string) => boolean;
    /** endereços (completos ou /caminhos) já conhecidos pelos casos ou por rodadas anteriores */
    hintUrls?: string[];
  } = {}
): Promise<ExploreResult> {
  const maxPages = opts.maxPages ?? 8;
  const maxDepth = opts.maxDepth ?? 2;
  const deadline = Date.now() + (opts.maxCrawlMs ?? 15 * 60 * 1000);
  const maxClicks = opts.maxClicksPerPage ?? 12;
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  const origin = new URL(startUrl).origin;
  const visited = new Set<string>();
  const queue: { url: string; depth: number }[] = [{ url: normalizeUrl(startUrl), depth: 0 }];
  const pages: PageFinding[] = [];

  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  // Um único contexto compartilhado por toda a exploração — é o que
  // garante que os cookies de sessão (login) persistam entre as páginas.
  const context = await patchContext(await browser.newContext());
  if (opts.noWrites) await installWriteGuard(context);

  let authMessage: string | undefined;
  const guided: { label: string; url?: string; found: boolean; reason?: string }[] = [];
  let seenMenu: string[] = [];
  let guidedNote: string | undefined;
  let guidedDone = !(opts.hintLabels && opts.hintLabels.length);

  try {
    if (opts.auth) {
      const lr = await performLogin(context, opts.auth);
      authMessage = lr.message;
      // começa pela tela em que o sistema caiu depois do login (ex.: /inicio): é nela que o menu do perfil aparece
      if (lr.landingUrl) {
        try {
          const land = normalizeUrl(lr.landingUrl);
          const lp = new URL(land);
          if (sameOrigin(land, origin) && !/login|entrar|signin/i.test(lp.pathname) && land !== queue[0].url) queue.unshift({ url: land, depth: 0 });
        } catch { /* ignora */ }
      }
    }
    for (const h of opts.hintUrls || []) {
      try {
        const u = normalizeUrl(new URL(h, origin).href);
        if (sameOrigin(u, origin)) queue.push({ url: u, depth: 1 });
      } catch {
        /* endereço inválido: ignora */
      }
    }

    while (queue.length && pages.length < maxPages && Date.now() < deadline && !opts.shouldStop?.()) {
      // "continua de onde parou": telas ainda desconhecidas na frente; as já conhecidas só entram se sobrar orçamento de páginas
      let idx = 0;
      if (opts.knownPaths && opts.knownPaths.size) {
        const keyOf = (u: string) => { try { const x = new URL(u); return x.pathname + (x.hash.startsWith("#/") ? x.hash.split("?")[0] : ""); } catch { return u; } };
        const fresh = queue.findIndex((q) => !opts.knownPaths!.has(keyOf(q.url)) && !visited.has(normalizeUrl(q.url)));
        if (fresh > 0) idx = fresh;
      }
      const next = queue.splice(idx, 1)[0]!;
      const cleanUrl = normalizeUrl(next.url);
      if (visited.has(cleanUrl) || next.depth > maxDepth) continue;
      if (next.depth > 0 && opts.skipUrl?.(cleanUrl)) continue;
      visited.add(cleanUrl);

      const page = await context.newPage();
      const consoleErrors: string[] = [];
      const httpErrors: { url: string; status: number }[] = [];

      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => {
        consoleErrors.push(`[erro JS] ${err.message}`);
      });
      // erros de API: durante o carregamento vão para a página; durante um clique, para o clique
      const apiErrors: ApiCallError[] = [];
      let sink: ApiCallError[] = apiErrors;
      page.on("response", (res) => {
        if (res.status() >= 400) httpErrors.push({ url: res.url(), status: res.status() });
        const req = res.request();
        if (isApiFailure(res.status(), req.resourceType()) && req.resourceType() !== "document") {
          sink.push({ method: req.method(), url: res.url(), status: res.status() });
        }
      });
      page.on("dialog", (d) => (opts.fillAndAdvance ? d.accept() : d.dismiss()).catch(() => {})); // sem "preencher e avançar", confirm()/alert() nunca confirma nada

      let title = "";
      let links: string[] = [];
      let formsFound = 0;
      let formInteractions: FormInteraction[] = [];
      let forms: FormSpec[] | undefined;
      let looseFields: FieldSpec[] | undefined;

      try {
        await page.goto(cleanUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
        // SPA: o menu só existe depois que o JavaScript monta a tela (e que a sessão é validada na API). Esperar antes de ler os links.
        await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
        await page.waitForSelector("a[href], button, input, form", { timeout: 6000 }).catch(() => {});
        const readLinks = async () => {
          title = await page.title();
          links = await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href));
        };
        try {
          await readLinks();
        } catch {
          // redirecionamento do próprio site (ex.: 404.html do GitHub Pages) destruiu o contexto: espera assentar e lê de novo
          await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
          await readLinks();
        }
        formsFound = await page.$$eval("form", (forms) => forms.length);
        if (opts.collectStructure && formsFound > 0) {
          forms = await describeForms(page).catch(() => undefined);
        }
        if (opts.collectStructure) {
          looseFields = await describeLooseFields(page).catch(() => undefined);
        }

        if (opts.fillForms && formsFound > 0) {
          try {
            formInteractions = await interactWithForms(page);
          } catch (err: any) {
            consoleErrors.push(`Erro ao interagir com formulários: ${err.message}`);
          }
        }
        if (opts.deep) {
          await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
        }
      } catch (err: any) {
        consoleErrors.push(`Erro ao navegar até a página: ${err.message}`);
      }

      // Regressão completa: clica em menus/abas/botões seguros (um a um, voltando ao estado inicial)
      let interactions: Interaction[] | undefined;
      let skippedRisky: string[] | undefined;
      if (opts.deep && !consoleErrors.some((e) => e.startsWith("Erro ao navegar"))) {
        interactions = [];
        const { safe, risky } = await findClickCandidates(page, maxClicks).catch(() => ({ safe: [], risky: [] as string[] }));
        skippedRisky = risky;
        let safeList = safe;
        if (opts.aiPlan && safe.length > 1) {
          const txt = (await page.evaluate(() => (document.body?.innerText || "").slice(0, 1800)).catch(() => "")) as string;
          const plan = await opts.aiPlan({ title, path: new URL(cleanUrl).pathname, text: txt, clicks: safe.map((c) => ({ label: c.label, inMenu: c.inMenu })) }).catch(() => null);
          if (plan && plan.click.length) safeList = plan.click.map((i) => safe[i]);
        }
        // fila de trabalho: itens da tela + itens que aparecem depois de abrir um menu/submenu (guardando o "pai" a reabrir)
        const known = new Set<string>(safe.map((c) => c.selector + "|" + c.label));
        const work: { cand: (typeof safe)[number]; via?: (typeof safe)[number] }[] = safeList.map((c) => ({ cand: c }));
        let clicksDone = 0;
        while (work.length && clicksDone < maxClicks * 2 && Date.now() < deadline) {
          const { cand, via } = work.shift()!;
          if (via) {
            // submenu: reabre o item pai antes de clicar no filho
            await page.locator(via.selector).first().click({ timeout: 3000 }).catch(() => {});
            await page.waitForTimeout(250);
          }
          const loc = page.locator(cand.selector).first();
          if ((await loc.count().catch(() => 0)) === 0) continue;
          const before = normalizeUrl(page.url());
          const captured: ApiCallError[] = [];
          const consoleBefore = consoleErrors.length;
          sink = captured;
          try {
            await loc.click({ timeout: 3000 });
            await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
            await page.waitForTimeout(250);
          } catch {
            sink = apiErrors;
            continue; // não deu para clicar (coberto, sumiu…): ignora sem barulho
          }
          sink = apiErrors;
          clicksDone++;
          const after = normalizeUrl(page.url());
          const moved = after !== before;
          // clicou e ficou na mesma tela: abriu uma janela (modal/drawer)? guarda o título e os campos — é o que o caso de teste espera ver
          let modal: { title: string; fields: string[] } | undefined;
          if (!moved) {
            modal = await page
              .evaluate(() => {
                const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const st = getComputedStyle(e as HTMLElement); return r.width > 120 && r.height > 80 && st.visibility !== "hidden" && st.display !== "none"; };
                const dlg = Array.from(document.querySelectorAll("[role=dialog], dialog[open], [aria-modal=true], [class*=modal i], [class*=drawer i]")).find(vis);
                if (!dlg) return null;
                const head = dlg.querySelector("h1, h2, h3, h4, [class*=title i], [class*=header i]") as HTMLElement | null;
                const title = ((head && head.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 80);
                const fields = Array.from(dlg.querySelectorAll("input, select, textarea")).filter((e) => (e as HTMLInputElement).type !== "hidden" && vis(e.parentElement || e)).map((e) => {
                  const el = e as HTMLInputElement;
                  const lab = (el.id && document.querySelector(`label[for="${el.id}"]`)) as HTMLElement | null;
                  return ((lab && lab.innerText) || el.getAttribute("aria-label") || el.placeholder || el.name || el.type || "").replace(/\s+/g, " ").trim().slice(0, 40);
                }).filter(Boolean).slice(0, 12);
                return title ? { title, fields } : null;
              })
              .then((m) => m || undefined)
              .catch(() => undefined);
          }
          interactions.push({
            modal,
            label: cand.label,
            selector: cand.selector,
            kind: moved && sameOrigin(after, origin) ? "nav" : "click",
            inMenu: cand.inMenu,
            via: via ? { label: via.label, selector: via.selector } : undefined,
            urlAfter: moved ? after : undefined,
            apiErrors: captured,
            consoleErrors: consoleErrors.slice(consoleBefore),
          });
          if (moved && sameOrigin(after, origin) && !visited.has(after)) queue.push({ url: after, depth: next.depth + 1 });
          // clicou e a tela não mudou de endereço: talvez abriu um menu/submenu — procura itens novos
          if (!moved && !via) {
            const again = await findClickCandidates(page, maxClicks).catch(() => ({ safe: [], risky: [] as string[] }));
            for (const c of again.safe) {
              const k = c.selector + "|" + c.label;
              if (!known.has(k)) {
                known.add(k);
                work.push({ cand: c, via: cand });
              }
            }
            skippedRisky = [...new Set([...(skippedRisky || []), ...again.risky])].slice(0, 20);
          }
          // volta ao estado inicial: navegou ou abriu submenu → recarrega a página; senão fecha modal/menu com Esc
          if (moved || via) {
            await page.goto(cleanUrl, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
            await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
          } else {
            await page.keyboard.press("Escape").catch(() => {});
          }
        }
      }

      // limpeza: cliques que não levaram a lugar nenhum mas têm o mesmo nome de um item que navega, ou que são o próprio item da tela atual
      if (interactions) {
        const navLabels = new Set(interactions.filter((i) => i.kind === "nav").map((i) => i.label.toLowerCase()));
        const plain = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
        const here = [plain(title), plain(new URL(cleanUrl).pathname.split("/").filter(Boolean).pop() || "")].filter(Boolean);
        interactions = interactions.filter((i) => i.kind === "nav" || (!navLabels.has(i.label.toLowerCase()) && !(i.inMenu && here.includes(plain(i.label)))));
      }

      // Preencher e avançar: preenche, clica em Avançar/Salvar/Enviar e repete (assistentes de várias etapas)
      let flow: FlowStep[] | undefined;
      if (opts.fillAndAdvance && !consoleErrors.some((e) => e.startsWith("Erro ao navegar"))) {
        flow = [];
        const rules = opts.rules || new Map<string, FieldRule>();
        // tela de lista (sem campos para preencher): abre o formulário de "Novo/Criar" para o robô criar um item com a tag
        if (opts.canCreate?.(cleanUrl) !== false && (await describeLooseFields(page).catch(() => [])).length === 0) {
          const createBtn = page
            .locator("button, a, [role=button]")
            .filter({ hasText: /^\s*(\+\s*)?(novo|nova|criar|adicionar|cadastrar|incluir)\b/i })
            .filter({ hasNotText: /importar|exportar|excluir|apagar|remover/i })
            .first();
          if (await createBtn.count().catch(() => 0)) {
            const label = ((await createBtn.innerText().catch(() => "")) || "").trim();
            if (label && !isRiskyLabel(label)) {
              await createBtn.click({ timeout: 3000 }).catch(() => {});
              await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
              await page.waitForTimeout(500);
            }
          }
        }
        for (let n = 0; n < 6 && Date.now() < deadline; n++) {
          const fields = await describeLooseFields(page).catch(() => []);
          let adv = await findAdvanceButton(page).catch(() => null);
          const aiVals: Record<string, string> = {};
          const fillAll = async () => {
            if (opts.aiFill && fields.length) {
              const sug = await opts.aiFill({ title, path: new URL(cleanUrl).pathname, fields: fields.map((f) => ({ label: f.label || f.placeholder || f.name, type: f.type, required: f.required, options: f.firstOption })) }).catch(() => ({} as Record<number, string>));
              fields.forEach((f, i) => { if (sug[i]) aiVals[f.selector] = sug[i]; });
            }
            for (const f of fields) await fillFieldNow(page, f, rules, aiVals[f.selector]);
          };
          let filled = false;
          // botão desabilitado até preencher (ex.: janela "Verificar cadastro" pede o CPF antes): preenche e procura de novo
          if (!adv && fields.length) {
            await fillAll(); filled = true;
            await page.waitForTimeout(300);
            adv = await findAdvanceButton(page).catch(() => null);
          }
          if (!adv) break;
          if (!filled) await fillAll();
          const sigBefore = normalizeUrl(page.url()) + "|" + fields.map((f) => f.selector).join(",");
          const captured: ApiCallError[] = [];
          const consoleBefore = consoleErrors.length;
          sink = captured;
          const urlBefore = normalizeUrl(page.url());
          try {
            await page.locator(`${adv.selector}:visible`).first().click({ timeout: 3000 });
            await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
            await page.waitForTimeout(300);
          } catch {
            sink = apiErrors;
            break;
          }
          sink = apiErrors;
          const urlAfter = normalizeUrl(page.url());
          flow.push({
            fields,
            advance: adv,
            urlAfter: urlAfter !== urlBefore ? urlAfter : undefined,
            apiErrors: captured,
            consoleErrors: consoleErrors.slice(consoleBefore),
          });
          if (urlAfter !== urlBefore && sameOrigin(urlAfter, origin) && !visited.has(urlAfter)) queue.push({ url: urlAfter, depth: next.depth + 1 });
          const fieldsAfter = await describeLooseFields(page).catch(() => []);
          const sigAfter = urlAfter + "|" + fieldsAfter.map((f) => f.selector).join(",");
          // valor da IA aceito = nada deu erro e a tela avançou/mudou
          if (opts.onLearnedValue && Object.keys(aiVals).length && !captured.length && consoleErrors.length === consoleBefore && sigAfter !== sigBefore) {
            for (const f of fields) {
              const v = aiVals[f.selector];
              if (v) { try { opts.onLearnedValue({ name: (f as any).name, id: (f as any).id, label: (f as any).label, placeholder: (f as any).placeholder, type: f.type, value: v }); } catch { /* só um extra */ } }
            }
          }
          if (sigAfter === sigBefore) break; // nada mudou: fim do fluxo (ou formulário simples)
        }
        if (flow.length) {
          await page.goto(cleanUrl, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
          await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
        }
      }

      const screenText = (await page.evaluate(() => (document.body?.innerText || "").slice(0, 6000)).catch(() => "")) as string;
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
      const filePath = path.join(UPLOADS_DIR, fileName);
      let screenshotUrl: string | undefined;
      try {
        await page.screenshot({ path: filePath, fullPage: true });
        screenshotUrl = `/uploads/exploratory/${fileName}`;
      } catch {
        // segue sem screenshot se a página já quebrou
      }

      let tablesFound = 0;
      let tableIssues: TableIssue[] | undefined;
      if (opts.tables ?? opts.deep) {
        try {
          tablesFound = await page.locator("table").count();
          if (tablesFound > 0) tableIssues = (await page.evaluate(TABLE_PROBE_SRC)) as TableIssue[];
        } catch {
          // a tabela navegou/recarregou durante o teste: sem veredito nesta tela
        }
      }

      // guiado pelos casos: procura cada nome de menu/tela pelo TEXTO (vale para link, botão, div ou ícone com texto) e clica
      if (!guidedDone && next.depth === 0 && pages.length === 0) {
        guidedDone = true;
        const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
        const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const reset = async () => {
          await page.goto(cleanUrl, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
          await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(300);
        };
        await reset();
        // o que o robô realmente enxerga: textos curtos e visíveis de menus, links e botões
        const collectMenu = async (): Promise<string[]> => (await page
          .evaluate(() => {
            const out: string[] = [];
            const vis = (e: Element) => {
              const r = (e as HTMLElement).getBoundingClientRect();
              const st = getComputedStyle(e as HTMLElement);
              return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
            };
            const add = (e: Element) => {
              const t = ((e as HTMLElement).innerText || "").replace(/\s+/g, " ").trim();
              if (t && t.length <= 40 && !out.includes(t)) out.push(t);
            };
            for (const e of Array.from(document.querySelectorAll("aside *, nav *, header *, [role=menuitem], [role=tab], [role=link], a[href], button, li, [onclick]"))) {
              if (!vis(e)) continue;
              add(e);
              if (out.length >= 40) break;
            }
            // menus de SPA feitos com <div>/<span> (sem href nem onclick): pega textos curtos "folha" na faixa lateral esquerda ou no topo
            for (const e of Array.from(document.querySelectorAll("div, span, p, a, li, label"))) {
              if (out.length >= 70) break;
              if (!vis(e) || e.children.length > 0) continue;
              const r = (e as HTMLElement).getBoundingClientRect();
              if (r.left < 360 || r.top < 120) add(e);
            }
            return out;
          })
          .catch(() => [] as string[])) as string[];
        // SPA lenta: o menu só aparece depois que a tela monta; tenta de novo por até ~12 s antes de dizer que não viu nada
        for (let tryNo = 0; tryNo < 6; tryNo++) {
          seenMenu = await collectMenu();
          if (seenMenu.length >= 4) break;
          await page.waitForTimeout(2000);
          await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
        }
        if (seenMenu.length < 4) {
          const snap = await page.evaluate(() => ({ title: document.title, text: (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 160) })).catch(() => ({ title: "", text: "" }));
          guidedNote = `na hora de ler o menu o robô estava em ${page.url()} (título "${snap.title}") e a tela mostrava: "${snap.text || "(nada visível)"}"`;
        }
        let burgerTried = false;
        for (const label of (opts.hintLabels || []).slice(0, 60)) {
          if (Date.now() > deadline) break;
          const r: { label: string; url?: string; found: boolean; reason?: string } = { label, found: false };
          try {
            // 1) texto exato; 2) sem diferença de maiúsculas/acentos; 3) item de menu que contém o nome
            const tryFind = async (loc: ReturnType<Page["getByText"]>) => {
              for (const cand of (await loc.all()).slice(0, 8)) if (await cand.isVisible().catch(() => false)) return cand;
              return undefined;
            };
            let target = await tryFind(page.getByText(label, { exact: true }));
            if (!target) {
              const findHit = () => seenMenu.find((m) => norm(m) === norm(label)) || seenMenu.find((m) => norm(m).startsWith(norm(label) + " ") && norm(m).length <= norm(label).length + 30) || seenMenu.find((m) => norm(m).includes(norm(label)) && norm(m).length <= norm(label).length + 14);
              let hit = findHit();
              if (hit) target = await tryFind(page.getByText(new RegExp(`^\\s*${esc(hit)}\\s*$`, "i")));
              // menu lateral recolhido atrás de um ícone (hambúrguer): abre uma vez e lê de novo
              if (!target && !burgerTried) {
                burgerTried = true;
                const opened = await page.evaluate(() => {
                  const cands = Array.from(document.querySelectorAll("button, [role=button], [aria-label], [class*=burger i], [class*=hamburg i], [class*=menu-toggle i], [class*=toggle i], header div, header span, header svg"));
                  for (const e of cands) {
                    const r = (e as HTMLElement).getBoundingClientRect();
                    if (r.width < 8 || r.height < 8 || r.left > 160 || r.top > 140) continue;
                    const txt = ((e as HTMLElement).innerText || "").trim();
                    const aria = (e.getAttribute("aria-label") || "") + " " + String((e as HTMLElement).className || "");
                    if (txt.length > 2 && !/menu/i.test(aria)) continue;
                    (e as HTMLElement).click();
                    return true;
                  }
                  return false;
                }).catch(() => false);
                if (opened) {
                  await page.waitForTimeout(700);
                  const more = await collectMenu();
                  seenMenu = [...new Set([...seenMenu, ...more])];
                  hit = findHit();
                  if (hit) target = await tryFind(page.getByText(new RegExp(`^\\s*${esc(hit)}\\s*$`, "i")));
                }
              }
            }
            if (!target) {
              r.reason = "esse texto não aparece na tela inicial (talvez seu perfil de acesso não tenha esse menu)";
              guided.push(r);
              continue;
            }
            const before = normalizeUrl(page.url());
            await target.click({ timeout: 3000 });
            await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
            await page.waitForTimeout(500);
            const after = normalizeUrl(page.url());
            if (sameOrigin(after, origin) && after !== before) {
              r.found = true;
              r.url = after;
              if (!visited.has(after)) queue.push({ url: after, depth: 1 });
            } else r.reason = "cliquei, mas o endereço da tela não mudou";
            await reset();
          } catch {
            r.reason = "achei o texto, mas não consegui clicar";
          }
          guided.push(r);
        }
      }

      await page.close();

      pages.push({
        url: cleanUrl,
        title,
        screenshotUrl,
        consoleErrors,
        httpErrors,
        formsFound,
        linksFound: links.length,
        formInteractions,
        forms,
        fields: looseFields,
        text: screenText,
        tablesFound,
        tableIssues,
        apiErrors,
        interactions,
        skippedRisky,
        flow,
      });
      try { opts.onProgress?.(pages.length, maxPages, cleanUrl); } catch { /* só informativo */ }

      for (const link of links) {
        const clean = normalizeUrl(link);
        if (sameOrigin(clean, origin) && !visited.has(clean)) {
          queue.push({ url: clean, depth: next.depth + 1 });
        }
      }
    }
  } finally {
    await browser.close();
  }

  const totalErrors = pages.reduce(
    (acc, p) => acc + p.consoleErrors.length + p.httpErrors.length,
    0
  );

  return { pages, totalErrors, authMessage, guided: guided.length ? guided : undefined, seenMenu: seenMenu.length ? seenMenu : undefined, guidedNote };
}
/** Abre o navegador, entra com o perfil e lista/edita/apaga só o que leva a tag do robô nas telas informadas. */
export async function cleanupOwnData(
  auth: AuthConfig | undefined,
  urls: string[],
  opts: { tag?: string; edit?: boolean; remove?: boolean }
): Promise<OwnDataReport> {
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  const context = await patchContext(await browser.newContext());
  try {
    if (auth) await performLogin(context, auth);
    return await manageOwnData(context, urls, opts);
  } finally {
    await browser.close();
  }
}
