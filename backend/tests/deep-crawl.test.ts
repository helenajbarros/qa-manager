jest.mock("../src/config/db", () => ({ prisma: {} }));
import { isRiskyLabel, isApiFailure } from "../src/services/deep-crawl";
import { generateForPage } from "../src/services/autopilot-generator.service";
import { validateAutomationScript } from "../src/services/script-safety.service";
import { parseScript } from "../src/services/export/ir";

describe("cliques seguros (regressão completa)", () => {
  it.each(["Excluir", "Excluir todos os clientes", "Apagar conta", "Remover item", "Delete", "Sair", "Logout", "Sign out", "Pagar agora", "Comprar", "Finalizar pedido", "Confirmar", "Enviar", "Salvar", "Publicar", "Desativar usuário", "Cancelar pedido"])(
    "NÃO clica em %s",
    (label) => expect(isRiskyLabel(label)).toBe(true)
  );
  it.each(["Início", "Clientes", "Relatórios", "Configurações", "Mostrar inativos", "Ativos", "Alternar tema", "Relatório mensal", "Limpar filtros", "Filtrar", "Próxima página"])(
    "clica em %s",
    (label) => expect(isRiskyLabel(label)).toBe(false)
  );
});

describe("o que conta como erro de API", () => {
  it("5xx sempre; 4xx só em xhr/fetch e sem 401/403", () => {
    expect(isApiFailure(500, "xhr")).toBe(true);
    expect(isApiFailure(503, "document")).toBe(true);
    expect(isApiFailure(404, "fetch")).toBe(true);
    expect(isApiFailure(422, "xhr")).toBe(true);
    expect(isApiFailure(401, "fetch")).toBe(false);
    expect(isApiFailure(403, "xhr")).toBe(false);
    expect(isApiFailure(404, "image")).toBe(false);
    expect(isApiFailure(200, "xhr")).toBe(false);
  });
});

describe("testes gerados pela regressão completa", () => {
  const page: any = {
    url: "http://x.com/clientes",
    title: "Clientes",
    consoleErrors: [],
    httpErrors: [],
    apiErrors: [],
    formsFound: 0,
    linksFound: 0,
    formInteractions: [],
    interactions: [
      { label: "Relatórios", selector: 'button:has-text("Relatórios")', kind: "nav", inMenu: true, urlAfter: "http://x.com/relatorios", apiErrors: [], consoleErrors: [] },
      { label: "Clientes", selector: 'button:has-text("Clientes")', kind: "click", inMenu: true, apiErrors: [], consoleErrors: [] },
      { label: "Mostrar inativos", selector: '[role="tab"]:has-text("Mostrar inativos")', kind: "click", apiErrors: [{ method: "GET", url: "http://x.com/api/c", status: 500 }], consoleErrors: [] },
    ],
  };
  const tests = generateForPage(page, { baseUrl: "http://x.com", rules: new Map(), submitForms: false } as any);
  const nav = tests.find((t) => t.key.startsWith("ap:nav:"))!;
  const click = tests.find((t) => t.key.startsWith("ap:click:"))!;

  it("gera navegação e clique de conteúdo, mas não clique no próprio item de menu", () => {
    expect(tests.filter((t) => t.key.startsWith("ap:nav:"))).toHaveLength(1);
    expect(tests.filter((t) => t.key.startsWith("ap:click:"))).toHaveLength(1);
    expect(nav.key).toBe("ap:nav:relatorios>/relatorios");
    expect(click.title).toContain("Mostrar inativos");
  });
  it("scripts passam na validação de segurança", () => {
    for (const t of [nav, click]) expect(validateAutomationScript(t.script)).toEqual({ ok: true, reasons: [] });
  });
  it("a navegação confere a URL de destino e ambos acusam erro de API", () => {
    expect(nav.script).toContain("expect(page.url()).toMatch(/\\/relatorios/);");
    for (const t of [nav, click]) {
      expect(t.script).toContain("resourceType() === 'xhr'");
      expect(t.script).toContain("expect(__erros.join(' | ')).toBe('');");
    }
  });
  it("exportam sem passos 'raw' (ficam nas ferramentas externas)", () => {
    for (const t of [nav, click]) expect(parseScript(t.script).rawCount).toBe(0);
  });
});

describe("preencher e avançar", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { advanceRank, autoValue, AUTO_PREFIX } = require("../src/services/deep-crawl");
  it("avançar/próximo/continuar têm prioridade sobre salvar/enviar; nunca excluir/pagar/sair", () => {
    expect(advanceRank("Próximo")).toBeGreaterThan(advanceRank("Salvar"));
    expect(advanceRank("Continuar")).toBe(2);
    expect(advanceRank("Enviar")).toBe(1);
    for (const l of ["Excluir", "Sair", "Pagar", "Cancelar", "Comprar", "Aprovar", "Voltar", "Filtrar"]) expect(advanceRank(l)).toBe(0);
  });
  const f = (o: any) => ({ selector: "[id=x]", tag: "input", type: "text", name: "", id: "", label: "", placeholder: "", ariaLabel: "", required: false, visible: true, ...o });
  it("textos livres levam o prefixo QA-AUTO; e-mail/CPF usam valores gerados", () => {
    const rules = new Map();
    expect(autoValue(rules, f({ name: "nome", label: "Nome completo" })).value.startsWith(AUTO_PREFIX)).toBe(true);
    expect(autoValue(rules, f({ name: "obs", tag: "textarea", type: "textarea" })).value.startsWith(AUTO_PREFIX)).toBe(true);
    expect(autoValue(rules, f({ name: "email", type: "email" })).value).toBe("{{email_descartavel}}");
    expect(autoValue(rules, f({ name: "cpf" })).value).toBe("{{cpf_valido}}");
  });
  it("respeita maxLength e regra cadastrada na massa de dados", () => {
    expect(autoValue(new Map(), f({ name: "nome", maxLength: 10 })).value.length).toBeLessThanOrEqual(10);
    const rules = new Map([["nome", { key: "nome", type: "name", valid: ["Joana"], invalid: [] }]]) as any;
    expect(autoValue(rules, f({ name: "nome" })).value).toBe("Joana");
  });
  const page: any = {
    url: "http://x.com/cadastro", title: "Cadastro", consoleErrors: [], httpErrors: [], apiErrors: [], formsFound: 0, linksFound: 0, formInteractions: [],
    flow: [
      { fields: [f({ selector: '[id="nome"]', name: "nome" }), f({ selector: '[id="uf"]', tag: "select", type: "select-one", firstOption: "SP" })], advance: { label: "Próximo", selector: '[id="next"]' }, apiErrors: [], consoleErrors: [] },
      { fields: [f({ selector: '[id="termos"]', type: "checkbox" })], advance: { label: "Salvar", selector: '[id="save"]' }, apiErrors: [], consoleErrors: [] },
    ],
  };
  const t = generateForPage(page, { baseUrl: "http://x.com", rules: new Map(), submitForms: false, autoFill: true } as any).find((x) => x.key === "ap:flow:/cadastro")!;
  it("gera um teste de fluxo com as etapas na ordem", () => {
    expect(t.title).toContain("2 etapas");
    const i1 = t.script.indexOf('"Próximo"') >= 0 ? 0 : t.script.indexOf("[id=\\\"next\\\"]");
    expect(i1).toBeGreaterThanOrEqual(0);
    expect(t.script.indexOf('[id=\\"next\\"]')).toBeLessThan(t.script.indexOf('[id=\\"save\\"]'));
    expect(t.script).toContain("QA-AUTO");
    expect(t.script).toContain('.selectOption("SP")');
    expect(t.script).toContain(".check()");
  });
  it("passa na validação de segurança e exporta sem passos 'raw'", () => {
    expect(validateAutomationScript(t.script)).toEqual({ ok: true, reasons: [] });
    expect(parseScript(t.script).rawCount).toBe(0);
  });
});

describe("submenus", () => {
  it("o teste de um item de submenu abre o menu pai antes de clicar", () => {
    const page: any = {
      url: "http://x.com/", title: "Início", consoleErrors: [], httpErrors: [], apiErrors: [], formsFound: 0, linksFound: 0, formInteractions: [],
      interactions: [{ label: "Produtos", selector: 'button:has-text("Produtos")', kind: "nav", inMenu: true, via: { label: "Cadastros", selector: 'button:has-text("Cadastros")' }, urlAfter: "http://x.com/produtos", apiErrors: [], consoleErrors: [] }],
    };
    const t = generateForPage(page, { baseUrl: "http://x.com", rules: new Map(), submitForms: false } as any).find((x) => x.key.startsWith("ap:nav:"))!;
    expect(t.script.indexOf("Cadastros")).toBeGreaterThan(-1);
    expect(t.script.indexOf("Cadastros")).toBeLessThan(t.script.indexOf("Produtos"));
    expect(t.steps.some((s) => s.action.includes('Abrir o menu "Cadastros"'))).toBe(true);
    expect(validateAutomationScript(t.script)).toEqual({ ok: true, reasons: [] });
    expect(parseScript(t.script).rawCount).toBe(0);
  });
});

describe("advanceRank: verificar antes de cadastrar", () => {
  test("Verificar/Consultar/Validar avançam; Excluir nunca", () => {
    const { advanceRank } = require("../src/services/deep-crawl");
    expect(advanceRank("Verificar")).toBe(2);
    expect(advanceRank("Consultar CPF")).toBe(2);
    expect(advanceRank("Validar")).toBe(2);
    expect(advanceRank("Excluir")).toBe(0);
  });
});
