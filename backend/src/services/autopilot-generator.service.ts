import type { PageFinding, FormSpec, FieldSpec } from "./exploratory.service";
import { fieldKey, inferFieldType, valueForField, invalidValuesForField, withQaTag, FieldRule } from "./test-data.service";
import { tableTestScript } from "./table-probe";
import { smellScript } from "./screen-smells";
import { js } from "./recording-builder.service";
import { autoValue } from "./deep-crawl";

/**
 * Gera casos de teste (passos + script Playwright) a partir do que o Agente
 * Exploratório viu em cada página. Função pura: não abre navegador nem banco,
 * por isso é testável. Os valores vêm da massa de dados do projeto (ou são
 * gerados); senhas e valores "que envelhecem" ficam como {{variáveis}} no
 * script e só são trocados na hora de executar.
 */

export interface GeneratedTest {
  /** chave estável: a mesma página gera sempre a mesma chave (permite comparar rodadas) */
  key: string;
  title: string;
  module: string;
  type: "SMOKE" | "FUNCTIONAL";
  priority: "HIGH" | "MEDIUM" | "LOW";
  steps: { action: string; expected: string }[];
  script: string;
  tags: string[];
}

export interface GenContext {
  baseUrl: string; // sem barra final
  rules: Map<string, FieldRule>;
  submitForms: boolean;
  /** perfil usado nos testes de login válido (ex.: "admin"); sem perfil, não gera login válido */
  profile?: string;
  /** gera um teste de acessibilidade (axe) por página */
  accessibility?: boolean;
  /** gera um teste de performance (tempo de carregamento) por página */
  performance?: boolean;
  /** gera um teste de responsividade (celular e tablet) por página */
  responsive?: boolean;
  /** módulos cadastrados no projeto (nome de exibição) */
  modulesRegistered?: string[];
  /** limite do tempo de carregamento (ms) no teste de performance */
  perfBudgetMs?: number;
  /** modo "preencher e avançar": textos livres levam o prefixo QA-AUTO */
  autoFill?: boolean;
  /** itens QA-AUTO que o robô já criou e ainda existem (tela + texto): o teste de cadastro não envia o formulário para não criar outro */
  ownItems?: { url: string; text: string }[];
  /** preenchido pelo gerador: telas em que o envio foi evitado por já existir item do robô */
  reusedOwn?: string[];
}

const FORM_SUFFIX = /\/(novo|nova|new|cadastro|cadastrar|criar|create|add|adicionar|incluir)$/i;
const pathnameOf = (u: string) => { try { return new URL(u, "http://x").pathname.replace(/\/+$/, "") || "/"; } catch { return u; } };
/** O robô já criou um item na lista ligada a este formulário? (ex.: formulário em /startups/novo e item visto em /startups) */
export function ownItemFor(pageUrl: string, own?: { url: string; text: string }[]): { url: string; text: string } | null {
  if (!own?.length) return null;
  const page = pathnameOf(pageUrl);
  const list = page.replace(FORM_SUFFIX, "") || "/";
  return own.find((o) => { const p = pathnameOf(o.url); return p === page || p === list || p.startsWith(list + "/"); }) || null;
}

export function relativePath(url: string, baseUrl: string): string {
  try {
    const u = new URL(url);
    const b = new URL(baseUrl);
    if (u.origin === b.origin) return (u.pathname + u.search) || "/";
  } catch {
    /* cai no retorno abaixo */
  }
  return url;
}

function gotoLine(url: string, ctx: GenContext): string {
  const rel = relativePath(url, ctx.baseUrl);
  const target = rel.startsWith("/") ? `BASE_URL + ${js(rel)}` : js(rel);
  return `const __resp = await page.goto(${target}, { waitUntil: 'domcontentloaded' });`;
}

const PRELUDE = [
  "const __erros = [];",
  "page.on('pageerror', (e) => { __erros.push('Erro JS: ' + e.message); });",
  "page.on('response', (r) => { if (r.status() >= 500 || (r.status() >= 400 && r.status() !== 401 && r.status() !== 403 && (r.request().resourceType() === 'xhr' || r.request().resourceType() === 'fetch'))) { __erros.push('HTTP ' + r.status() + ' em ' + r.url()); } });",
];
const CHECK_ERRORS = ["expect(__erros.join(' | ')).toBe('');"];

function slugLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Caminho-base do sistema (ex.: "/qa-manager" quando ele fica em github.io/qa-manager/) — não é um módulo. */
export function basePathOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/**
 * Módulo de uma tela: o primeiro trecho do caminho, SEM o caminho-base do sistema.
 * Se o projeto cadastrou seus módulos, usa o nome cadastrado (ex.: /usuarios → "Usuários").
 */
export function moduleOf(path: string, opts?: { base?: string; registered?: string[] }): string {
  let p = path.split("?")[0].split("#")[0];
  const base = opts?.base;
  if (base && (p === base || p.startsWith(base + "/"))) p = p.slice(base.length);
  const seg = p.split("/").filter(Boolean)[0];
  if (!seg) return "Home";
  const raw = seg.replace(/[-_]/g, " ");
  const reg = (opts?.registered || []).find((r) => plain(r) === plain(raw));
  if (reg) return reg;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Descobre o módulo de um caso escrito à mão pelo texto (título/passos), usando os módulos cadastrados no projeto. */
export function inferModule(text: string, registered: string[]): string | null {
  const t = ` ${plain(text)} `;
  let best: string | null = null;
  let bestLen = 0;
  for (const r of registered) {
    const k = plain(r);
    if (k.length >= 3 && t.includes(` ${k} `) && k.length > bestLen) { best = r; bestLen = k.length; }
  }
  return best;
}

function visibleFields(form: FormSpec): FieldSpec[] {
  return form.fields.filter((f) => f.visible);
}

const locator = (sel: string) => `page.locator(${js(sel)}).first()`;

function fillLines(form: FormSpec, ctx: GenContext): { lines: string[]; steps: { action: string; expected: string }[] } {
  const lines: string[] = [];
  const steps: { action: string; expected: string }[] = [];
  for (const f of visibleFields(form)) {
    const hint = [f.name, f.id, f.ariaLabel, f.label, f.placeholder].join(" ");
    const key = fieldKey(f);
    const type = inferFieldType(hint, f.type);
    const shown = f.label || f.placeholder || f.name || f.id || key;
    if (f.tag === "select") {
      if (!f.firstOption) continue;
      lines.push(`await ${locator(f.selector)}.selectOption(${js(f.firstOption)});`);
      steps.push({ action: `Selecionar uma opção em "${shown}"`, expected: "Opção selecionada" });
    } else if (f.type === "checkbox" || f.type === "radio") {
      lines.push(`await ${locator(f.selector)}.check();`);
      steps.push({ action: `Marcar "${shown}"`, expected: "Marcado" });
    } else if (f.type === "password") {
      lines.push(`await ${locator(f.selector)}.fill(${js(valueForField(ctx.rules, key || "senha", "password"))});`);
      steps.push({ action: `Preencher "${shown}" com uma senha de teste`, expected: "Campo preenchido" });
    } else {
      const value = withQaTag(hint, ctx.autoFill ? autoValue(ctx.rules, f).value : valueForField(ctx.rules, key, type, f.type));
      lines.push(`await ${locator(f.selector)}.fill(${js(value)});`);
      steps.push({ action: `Preencher "${shown}" (${type})`, expected: "Campo preenchido" });
    }
  }
  return { lines, steps };
}

/** Hospedagem estática que serve o app de SPA via 404.html (ex.: GitHub Pages): rota direta devolve 404 e depois redireciona. */
export function isStaticSpaHost(baseUrl: string): boolean {
  try {
    return /\.github\.io$/i.test(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

export function generateForPage(page: PageFinding, ctx: GenContext): GeneratedTest[] {
  const path = relativePath(page.url, ctx.baseUrl);
  const mod = moduleOf(path, { base: basePathOf(ctx.baseUrl), registered: ctx.modulesRegistered });
  const tests: GeneratedTest[] = [];

  // 1) Smoke: a página abre, sem erro HTTP/JS
  const smoke = [
    ...PRELUDE,
    gotoLine(page.url, ctx),
    // GitHub Pages & similares respondem 404 em rota direta de SPA e só então redirecionam (404.html): não é falha do sistema
    ...(isStaticSpaHost(ctx.baseUrl) ? [] : ["expect(__resp && __resp.status() < 400 ? '' : 'A página respondeu HTTP ' + (__resp ? __resp.status() : 'sem resposta') + ' (esperado: abaixo de 400)').toBe('');"]),
    `await stepShot('Página carregada');`,
    ...(page.title ? ["expect(await page.title()).toBeTruthy();"] : []),
    ...CHECK_ERRORS,
  ];
  tests.push({
    key: `ap:smoke:${path}`,
    title: `Página ${path} — carrega sem erros`,
    module: mod,
    type: "SMOKE",
    priority: path === "/" ? "HIGH" : "MEDIUM",
    steps: [
      { action: `Acessar ${path}`, expected: "Página carregada (status < 400)" },
      { action: "Observar console e rede", expected: "Sem erro de JavaScript nem HTTP 5xx" },
    ],
    script: smoke.join("\n"),
    tags: ["autopilot", "smoke"],
  });

  // 1a) Conteúdo da tela: undefined/NaN/[object Object]/datas inválidas/variáveis de template/stack trace
  tests.push({
    key: `ap:smell:${path}`,
    title: `Página ${path} — sem valores quebrados no texto`,
    module: mod,
    type: "FUNCTIONAL",
    priority: "MEDIUM",
    steps: [
      { action: `Acessar ${path}`, expected: "Página carregada" },
      { action: "Ler o texto da tela", expected: 'Sem "undefined", "NaN", "[object Object]", datas inválidas, variáveis {{...}} ou erro técnico' },
    ],
    script: smellScript(path),
    tags: ["autopilot", "conteudo"],
  });

  // 1a2) Tabelas: ordenação, busca e paginação
  if ((page.tablesFound || 0) > 0) {
    tests.push({
      key: `ap:table:${path}`,
      title: `Página ${path} — tabela ordena, busca e pagina corretamente`,
      module: mod,
      type: "FUNCTIONAL",
      priority: "MEDIUM",
      steps: [
        { action: `Acessar ${path}`, expected: "Tabela carregada" },
        { action: "Clicar nos cabeçalhos das colunas", expected: "A coluna fica em ordem e o segundo clique inverte" },
        { action: "Buscar um termo que existe na tabela", expected: "Só aparecem linhas que contêm o termo; limpar restaura a lista" },
        { action: "Ir para a próxima página e voltar", expected: "Itens diferentes, sem repetição, e a volta mostra a página 1" },
      ],
      script: tableTestScript(path),
      tags: ["autopilot", "tabela"],
    });
  }

  // 1b) Acessibilidade: problemas graves/críticos (axe-core)
  if (ctx.accessibility) {
    tests.push({
      key: `ap:a11y:${path}`,
      title: `Página ${path} — sem problemas graves de acessibilidade`,
      module: mod,
      type: "FUNCTIONAL",
      priority: "LOW",
      steps: [
        { action: `Acessar ${path}`, expected: "Página carregada" },
        { action: "Rodar a verificação de acessibilidade (axe-core)", expected: "Nenhum problema grave ou crítico" },
      ],
      script: [
        gotoLine(page.url, ctx),
        "const __a11y = await auditA11y();",
        `await stepShot('Acessibilidade verificada');`,
        "expect(__a11y.join(' | ')).toBe('');",
      ].join("\n"),
      tags: ["autopilot", "acessibilidade"],
    });
  }

  // 1b2) Responsividade: a mesma tela em celular e tablet, sem rolagem horizontal, sem elementos cortados
  if (ctx.responsive) {
    tests.push({
      key: `ap:resp:${path}`,
      title: `Página ${path} — funciona em celular e tablet`,
      module: mod,
      type: "FUNCTIONAL",
      priority: "LOW",
      steps: [
        { action: `Acessar ${path} em tela de celular (375×667)`, expected: "Sem rolagem horizontal, sem elementos cortados e com alvos de toque de pelo menos 24 px" },
        { action: `Acessar ${path} em tela de tablet (768×1024)`, expected: "Sem rolagem horizontal, sem elementos cortados e com alvos de toque de pelo menos 24 px" },
      ],
      script: [
        gotoLine(page.url, ctx),
        "const __resp1 = await auditResponsive(375, 667);",
        `await stepShot('Celular (375×667)');`,
        "const __resp2 = await auditResponsive(768, 1024);",
        `await stepShot('Tablet (768×1024)');`,
        "expect([...__resp1, ...__resp2].join(' | ')).toBe('');",
      ].join("\n"),
      tags: ["autopilot", "responsivo"],
    });
  }

  // 1c) Performance: tempo de carregamento dentro do limite
  if (ctx.performance) {
    const budget = Math.max(500, Math.round(ctx.perfBudgetMs || 4000));
    tests.push({
      key: `ap:perf:${path}`,
      title: `Página ${path} — carrega em até ${budget / 1000}s`,
      module: mod,
      type: "FUNCTIONAL",
      priority: "LOW",
      steps: [
        { action: `Acessar ${path}`, expected: "Página carregada" },
        { action: "Medir o tempo de carregamento", expected: `Carrega em até ${budget} ms` },
      ],
      script: [
        gotoLine(page.url, ctx),
        "const __perf = await measurePerf();",
        `expect(__perf.load <= ${budget} ? '' : 'Carregou em ' + __perf.load + ' ms (limite ${budget} ms)').toBe('');`,
      ].join("\n"),
      tags: ["autopilot", "performance"],
    });
  }

  // 2) Formulários
  (page.forms || []).forEach((form) => {
    const fields = visibleFields(form);
    if (fields.length === 0) return;
    if (form.hasPassword) return; // login tem tratamento próprio (generateLoginTests)
    const base = `ap:form:${path}:${form.index}`;
    const formName = `Formulário ${form.index + 1} em ${path}`;

    // 2a) aceita dados válidos
    const { lines, steps } = fillLines(form, ctx);
    if (lines.length) {
      const body = [...PRELUDE, gotoLine(page.url, ctx), ...lines, `await stepShot('Formulário preenchido');`];
      const stepList = [{ action: `Acessar ${path}`, expected: "Página carregada" }, ...steps];
      const reuse = ctx.submitForms && form.submitSelector ? ownItemFor(page.url, ctx.ownItems) : null;
      if (reuse) {
        ctx.reusedOwn?.push(path);
        stepList.push({ action: `Não enviar: já existe o item do robô “${reuse.text.slice(0, 60)}” nesta tela`, expected: "Nenhum item novo é criado" });
      } else if (ctx.submitForms && form.submitSelector) {
        body.push(
          `await ${locator(form.submitSelector)}.click();`,
          `await page.waitForLoadState('networkidle').catch(() => {});`,
          `await stepShot('Depois de enviar');`
        );
        stepList.push({ action: "Enviar o formulário", expected: "Resposta sem erro" });
      }
      body.push(...CHECK_ERRORS);
      stepList.push({ action: "Observar console e rede", expected: "Sem erro de JavaScript nem HTTP 5xx" });
      tests.push({
        key: `${base}:valid`,
        title: `${formName} — aceita dados válidos`,
        module: mod,
        type: "FUNCTIONAL",
        priority: "MEDIUM",
        steps: stepList,
        script: body.join("\n"),
        tags: ["autopilot", "formulario"],
      });
    }

    // 2b) obrigatórios: enviar vazio não pode passar
    if (form.submitSelector && fields.some((f) => f.required)) {
      tests.push({
        key: `${base}:required`,
        title: `${formName} — não envia com campos obrigatórios vazios`,
        module: mod,
        type: "FUNCTIONAL",
        priority: "MEDIUM",
        steps: [
          { action: `Acessar ${path}`, expected: "Página carregada" },
          { action: "Enviar o formulário sem preencher nada", expected: "O envio é bloqueado e a página continua a mesma" },
        ],
        script: [
          ...PRELUDE,
          gotoLine(page.url, ctx),
          "const __antes = page.url();",
          `await ${locator(form.submitSelector)}.click();`,
          "await page.waitForTimeout(800);",
          `await stepShot('Depois de tentar enviar vazio');`,
          "expect(page.url()).toBe(__antes);",
          ...CHECK_ERRORS,
        ].join("\n"),
        tags: ["autopilot", "formulario", "validacao"],
      });
    }

    // 2c) valores inválidos em campos com validação do navegador (e-mail, pattern)
    fields
      .filter((f) => f.type === "email" || f.pattern)
      .slice(0, 3)
      .forEach((f, i) => {
        const key = fieldKey(f);
        const type = inferFieldType([f.name, f.id, f.label, f.placeholder].join(" "), f.type);
        const bad = invalidValuesForField(ctx.rules, key, type).find((v) => v !== "") || "abc";
        const shown = f.label || f.placeholder || f.name || f.id || key;
        tests.push({
          key: `${base}:invalid:${i}`,
          title: `${formName} — rejeita valor inválido em "${shown}"`,
          module: mod,
          type: "FUNCTIONAL",
          priority: "LOW",
          steps: [
            { action: `Acessar ${path}`, expected: "Página carregada" },
            { action: `Preencher "${shown}" com ${JSON.stringify(bad)}`, expected: "Campo considerado inválido" },
          ],
          script: [
            ...PRELUDE,
            gotoLine(page.url, ctx),
            `await ${locator(f.selector)}.fill(${js(bad)});`,
            `await stepShot('Valor inválido digitado');`,
            `expect(await ${locator(f.selector)}.evaluate((el) => el.checkValidity())).toBe(false);`,
            ...CHECK_ERRORS,
          ].join("\n"),
          tags: ["autopilot", "formulario", "validacao"],
        });
      });
  });


  // 3) Regressão completa: menus/abas/botões seguros que o rastreador clicou
  (page.interactions || []).forEach((it) => {
    const sel = locator(it.selector);
    // submenu: abre o item pai antes
    const openParent = it.via ? [`await ${locator(it.via.selector)}.click();`, "await page.waitForTimeout(300);"] : [];
    const parentStep = it.via ? [{ action: `Abrir o menu "${it.via.label}"`, expected: "Submenu aberto" }] : [];
    const shotLabel = `Depois de clicar em ${it.label.replace(/'/g, " ")}`;
    if (it.kind === "nav" && it.urlAfter) {
      const dest = relativePath(it.urlAfter, ctx.baseUrl);
      const destRe = dest.split("?")[0].replace(/[.*+?^${}()|\\/]/g, "\\$&").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
      tests.push({
        key: `ap:nav:${slugLabel(it.label)}>${dest}`,
        title: `Navegação — "${it.label}" abre ${dest}`,
        module: mod,
        type: "FUNCTIONAL",
        priority: "MEDIUM",
        steps: [
          { action: `Acessar ${path}`, expected: "Página carregada" },
          ...parentStep,
          { action: `Clicar em "${it.label}"`, expected: `Abre ${dest} sem erro de JavaScript nem de API` },
        ],
        script: [
          ...PRELUDE,
          gotoLine(page.url, ctx),
          "await page.waitForLoadState('networkidle').catch(() => {});",
          ...openParent,
          `await ${sel}.click();`,
          "await page.waitForLoadState('networkidle').catch(() => {});",
          `await stepShot(${js(shotLabel)});`,
          `expect(page.url()).toMatch(/${destRe}/);`,
          ...CHECK_ERRORS,
        ].join("\n"),
        tags: ["autopilot", "regressao-completa", "navegacao"],
      });
    } else if (!it.inMenu || it.via) {
      tests.push({
        key: `ap:click:${path}:${it.via ? slugLabel(it.via.label) + ">" : ""}${slugLabel(it.label)}`,
        title: it.modal ? `Tela ${path} — clicar em "${it.label}" abre a janela "${it.modal.title}"` : `Tela ${path} — clicar em "${it.label}" sem erros`,
        module: mod,
        type: "FUNCTIONAL",
        priority: "LOW",
        steps: [
          { action: `Acessar ${path}`, expected: "Página carregada" },
          ...parentStep,
          { action: `Clicar em "${it.label}"`, expected: it.modal ? `A janela "${it.modal.title}" abre${it.modal.fields.length ? ` com os campos: ${it.modal.fields.join(", ")}` : ""}; sem erro de JavaScript nem de API` : "Sem erro de JavaScript nem de API (4xx/5xx)" },
        ],
        script: [
          ...PRELUDE,
          gotoLine(page.url, ctx),
          "await page.waitForLoadState('networkidle').catch(() => {});",
          ...openParent,
          `await ${sel}.click();`,
          "await page.waitForLoadState('networkidle').catch(() => {});",
          `await stepShot(${js(shotLabel)});`,
          ...(it.modal ? [`expect(await page.getByText(${js(it.modal.title)}).first().isVisible().catch(() => false), ${js(`A janela "${it.modal.title}" não abriu depois de clicar em "${it.label}"`)}).toBe(true);`] : []),
          ...CHECK_ERRORS,
        ].join("\n"),
        tags: ["autopilot", "regressao-completa", "clique"],
      });
    }
  });


  // 4) Preencher e avançar: refaz o fluxo que o rastreador percorreu (campos → Avançar/Salvar/Enviar → próxima etapa)
  if (page.flow?.length) {
    const body: string[] = [];
    const steps: { action: string; expected: string }[] = [{ action: `Acessar ${path}`, expected: "Página carregada" }];
    page.flow.forEach((st, i) => {
      const { lines, steps: fs } = fillLines({ index: 0, fields: st.fields, hasPassword: false }, ctx);
      body.push(...lines);
      steps.push(...fs);
      body.push(`await ${locator(st.advance.selector)}.click();`, "await page.waitForLoadState('networkidle').catch(() => {});", `await stepShot(${js(`Etapa ${i + 1}: ${st.advance.label.replace(/'/g, " ")}`)});`);
      steps.push({ action: `Clicar em "${st.advance.label}"`, expected: i === page.flow!.length - 1 ? "Sem erro de JavaScript nem de API (4xx/5xx)" : "Avança para a próxima etapa" });
    });
    tests.push({
      key: `ap:flow:${path}`,
      title: `Fluxo ${path} — preencher e avançar (${page.flow.length} etapa${page.flow.length > 1 ? "s" : ""})`,
      module: mod,
      type: "FUNCTIONAL",
      priority: "HIGH",
      steps,
      script: [...PRELUDE, gotoLine(page.url, ctx), "await page.waitForLoadState('networkidle').catch(() => {});", ...body, ...CHECK_ERRORS].join("\n"),
      tags: ["autopilot", "regressao-completa", "fluxo"],
    });
  }

  return tests;
}

/** Testes da tela de login (visitada SEM sessão). */
export function generateLoginTests(loginUrl: string, forms: FormSpec[], ctx: GenContext): GeneratedTest[] {
  const form = forms.find((f) => f.hasPassword && f.submitSelector);
  if (!form) return [];
  const path = relativePath(loginUrl, ctx.baseUrl);
  const pass = form.fields.find((f) => f.type === "password");
  const user = form.fields.find((f) => f.visible && ["text", "email", "tel", ""].includes(f.type) && f.tag === "input");
  if (!pass || !user || !form.submitSelector) return [];
  const tags = ["autopilot", "login", "sem-login"]; // "sem-login": não aplicar o login automático antes
  const submit = locator(form.submitSelector);
  const tests: GeneratedTest[] = [];

  tests.push({
    key: "ap:login:vazio",
    title: "Login — não entra com campos vazios",
    module: "Login",
    type: "FUNCTIONAL",
    priority: "HIGH",
    steps: [
      { action: `Acessar ${path}`, expected: "Tela de login" },
      { action: "Clicar em entrar sem preencher", expected: "Continua na tela de login" },
    ],
    script: [
      ...PRELUDE,
      gotoLine(loginUrl, ctx),
      `await ${submit}.click();`,
      "await page.waitForTimeout(1000);",
      `await stepShot('Tentativa sem preencher');`,
      `expect(await ${locator(pass.selector)}.isVisible()).toBe(true);`,
      ...CHECK_ERRORS,
    ].join("\n"),
    tags,
  });

  tests.push({
    key: "ap:login:senha-errada",
    title: "Login — rejeita senha incorreta",
    module: "Login",
    type: "FUNCTIONAL",
    priority: "HIGH",
    steps: [
      { action: `Acessar ${path}`, expected: "Tela de login" },
      { action: "Entrar com usuário válido e senha errada", expected: "Acesso negado, continua na tela de login" },
    ],
    script: [
      ...PRELUDE,
      gotoLine(loginUrl, ctx),
      `await ${locator(user.selector)}.fill(${js(ctx.profile ? `{{${ctx.profile}.usuario}}` : "usuario.inexistente@exemplo.com")});`,
      `await ${locator(pass.selector)}.fill('SenhaErrada!999');`,
      `await ${submit}.click();`,
      "await page.waitForTimeout(1500);",
      `await stepShot('Depois de entrar com senha errada');`,
      // "continua sem acesso": o campo de senha ainda aparece, OU a URL segue na tela de login, OU há mensagem de erro
      `const __negado = (await ${locator(pass.selector)}.isVisible()) || ${path.length > 1 ? `page.url().includes(${js(path)}) || ` : ""}(await page.locator('[role="alert"], .error, .alert, .alert-danger, [class*="error"]').count()) > 0;`,
      `expect(__negado).toBe(true);`,
      ...CHECK_ERRORS,
    ].join("\n"),
    tags,
  });

  if (ctx.profile) {
    tests.push({
      key: "ap:login:valido",
      title: "Login — entra com credenciais válidas",
      module: "Login",
      type: "SMOKE",
      priority: "HIGH",
      steps: [
        { action: `Acessar ${path}`, expected: "Tela de login" },
        { action: `Entrar com o perfil "${ctx.profile}"`, expected: "Acesso liberado (sai da tela de login)" },
      ],
      script: [
        ...PRELUDE,
        gotoLine(loginUrl, ctx),
        `await ${locator(user.selector)}.fill(${js(`{{${ctx.profile}.usuario}}`)});`,
        `await ${locator(pass.selector)}.fill(${js(`{{${ctx.profile}.senha}}`)});`,
        `await ${submit}.click();`,
        "await page.waitForLoadState('networkidle').catch(() => {});",
        "await page.waitForTimeout(1000);",
        `await stepShot('Depois de entrar');`,
        `expect(await page.locator(${js(pass.selector)}).count()).toBe(0);`,
        ...CHECK_ERRORS,
      ].join("\n"),
      tags,
    });
  }
  return tests;
}
