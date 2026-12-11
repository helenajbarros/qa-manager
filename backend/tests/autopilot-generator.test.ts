jest.mock("../src/config/db", () => ({ prisma: {} }));
import { generateForPage, generateLoginTests, relativePath, moduleOf as moduleOf2, basePathOf, inferModule } from "../src/services/autopilot-generator.service";
import { validateAutomationScript } from "../src/services/script-safety.service";
import { substituteVariables } from "../src/services/test-data.service";

const field = (o: any) => ({ tag: "input", type: "text", name: "", id: "", label: "", placeholder: "", ariaLabel: "", required: false, visible: true, ...o });
const ctx = { baseUrl: "https://app.test", rules: new Map(), submitForms: false, profile: "admin" };

const page: any = {
  url: "https://app.test/cadastro?x=1",
  title: "Cadastro",
  consoleErrors: [], httpErrors: [], formsFound: 1, linksFound: 0, formInteractions: [],
  forms: [{
    index: 0, hasPassword: false, submitSelector: "[id=\"enviar\"]",
    fields: [
      field({ selector: "[name=\"cpf\"]", name: "cpf", required: true }),
      field({ selector: "[name=\"email\"]", name: "email", type: "email", required: true }),
      field({ selector: "select[name=\"uf\"]", tag: "select", type: "select-one", name: "uf", firstOption: "SP" }),
    ],
  }],
};

describe("autopilot-generator", () => {
  it("caminho relativo", () => {
    expect(relativePath("https://app.test/a?b=1", "https://app.test")).toBe("/a?b=1");
    expect(relativePath("https://outro.com/a", "https://app.test")).toBe("https://outro.com/a");
  });
  it("gera smoke, formulário, obrigatórios e inválido — todos com script válido", () => {
    const tests = generateForPage(page, ctx);
    const keys = tests.map((t) => t.key);
    expect(keys).toEqual(expect.arrayContaining(["ap:smoke:/cadastro?x=1", "ap:form:/cadastro?x=1:0:valid", "ap:form:/cadastro?x=1:0:required", "ap:form:/cadastro?x=1:0:invalid:0"]));
    for (const t of tests) {
      const r = validateAutomationScript(t.script);
      expect({ key: t.key, ok: r.ok }).toEqual({ key: t.key, ok: true });
    }
  });
  it("usa tokens dinâmicos para CPF/e-mail e valor literal para o resto", () => {
    const valid = generateForPage(page, ctx).find((t) => t.key.endsWith(":valid"))!;
    expect(valid.script).toContain("{{cpf_valido}}");
    expect(valid.script).toContain("{{email_descartavel}}");
    expect(valid.script).toContain('selectOption("SP")');
  });
  it("respeita regra confirmada do projeto", () => {
    const rules = new Map([["cpf", { key: "cpf", type: "cpf", valid: ["529.982.247-25"], invalid: [], examples: [], constraints: {}, messages: [] }]]) as any;
    const valid = generateForPage(page, { ...ctx, rules }).find((t) => t.key.endsWith(":valid"))!;
    expect(valid.script).toContain("529.982.247-25");
  });
  it("só envia o formulário quando pedido", () => {
    expect(generateForPage(page, ctx).find((t) => t.key.endsWith(":valid"))!.script).not.toContain(".click()");
    expect(generateForPage(page, { ...ctx, submitForms: true }).find((t) => t.key.endsWith(":valid"))!.script).toContain(".click()");
  });
  it("login: variáveis de credencial, sem senha no script", () => {
    const forms: any = [{ index: 0, hasPassword: true, submitSelector: "[id=\"entrar\"]", fields: [field({ selector: "[name=\"user\"]", name: "user" }), field({ selector: "[name=\"pass\"]", name: "pass", type: "password" })] }];
    const tests = generateLoginTests("https://app.test/login", forms, ctx);
    expect(tests.map((t) => t.key)).toEqual(["ap:login:vazio", "ap:login:senha-errada", "ap:login:valido"]);
    const valido = tests[2];
    expect(valido.script).toContain("{{admin.senha}}");
    const final = substituteVariables(valido.script, [{ profile: "admin", username: "a@b.c", password: 'p"w\\1' }]);
    expect(final).not.toContain("{{");
    expect(validateAutomationScript(final).ok).toBe(true);
  });
});

describe("acessibilidade e performance", () => {
  it("geram um teste por página e passam na validação de segurança", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { validateAutomationScript } = require("../src/services/script-safety.service");
    const c: any = { baseUrl: "https://app.test", rules: new Map(), submitForms: false, accessibility: true, performance: true, perfBudgetMs: 3000 };
    const pg: any = { url: "https://app.test/", title: "Home", consoleErrors: [], httpErrors: [], formsFound: 0, linksFound: 0, formInteractions: [], forms: [] };
    const tests = generateForPage(pg, c);
    const keys = tests.map((t) => t.key);
    expect(keys).toEqual(expect.arrayContaining(["ap:a11y:/", "ap:perf:/"]));
    for (const t of tests) expect(validateAutomationScript(t.script).ok).toBe(true);
    expect(tests.find((t) => t.key === "ap:perf:/")!.script).toContain("__perf.load <= 3000");
    // desligados: nada é gerado
    expect(generateForPage(pg, { ...c, accessibility: false, performance: false }).map((t) => t.key)).toEqual(["ap:smoke:/", "ap:smell:/"]);
  });
});

describe("hospedagem estática com SPA (GitHub Pages)", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { isStaticSpaHost, generateForPage } = require("../src/services/autopilot-generator.service");
  it("reconhece github.io e não cobra status < 400 na rota direta", () => {
    expect(isStaticSpaHost("https://helenajbarros.github.io/qa-manager/")).toBe(true);
    expect(isStaticSpaHost("https://app.cliente.com")).toBe(false);
    const ctx = { baseUrl: "https://u.github.io/app/", hasLogin: false } as any;
    const t = generateForPage({ url: "https://u.github.io/app/bugs", title: "Bugs", forms: [] } as any, ctx);
    expect(t[0].script).not.toContain("A página respondeu HTTP");
    const t2 = generateForPage({ url: "https://app.cliente.com/bugs", title: "Bugs", forms: [] } as any, { ...ctx, baseUrl: "https://app.cliente.com" });
    expect(t2[0].script).toContain("A página respondeu HTTP");
  });
});

describe("módulo de uma tela", () => {
  it("ignora o caminho-base do sistema e capitaliza", () => {
    expect(moduleOf2("/qa-manager/login", { base: basePathOf("https://x.github.io/qa-manager/") })).toBe("Login");
    expect(moduleOf2("/qa-manager/", { base: "/qa-manager" })).toBe("Home");
    expect(moduleOf2("/usuarios", { registered: ["Usuários"] })).toBe("Usuários");
  });
  it("descobre o módulo pelo texto do caso", () => {
    expect(inferModule("Listar casos vinculados", ["Usuários", "Casos"])).toBe("Casos");
    expect(inferModule("Criar usuarios e editar usuarios", ["Usuários"])).toBe("Usuários");
  });
});
