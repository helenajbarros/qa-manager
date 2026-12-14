import { bugTitleStarts, bugTitle, bugTitleHead, bugDescription, bugSteps, bugExpected, bugActual, describeActual, moduleLabel } from "../src/services/bug-writer";

const base = {
  module: "clientes",
  testTitle: "Cadastrar cliente com dados válidos",
  steps: [
    { action: "Acessar a tela de Clientes", expected: "" },
    { action: "Preencher o campo Nome com 'Maria'", expected: "" },
    { action: "Clicar em Salvar", expected: 'A mensagem "Cliente salvo" aparece' },
  ],
  baseUrl: "https://app.test",
  severity: "MAJOR",
  priority: "HIGH",
};

describe("redação de bugs (padrão sênior)", () => {
  it("título curto: Módulo — chamada que falhou", () => {
    const t = bugTitle({ ...base, networkErrors: [{ url: "https://app.test/api/clientes", status: 500, method: "POST" }] });
    expect(t).toBe("Clientes — POST /api/clientes retorna 500");
  });
  it("API 4xx: título traz a rota e o motivo lido da resposta", () => {
    const input = { ...base, label: "API", errorMessage: "HTTP 400 em https://x.test/api/v1/notices/list/acl", networkErrors: [{ url: "https://x.test/api/v1/notices/list/acl", status: 400, method: "POST" }],
      netDetails: [{ method: "POST", url: "https://x.test/api/v1/notices/list/acl", status: 400, responseBody: '{"status":"error","message":"Body validation error","data":[{"expected":"x","received":"undefined","code":"invalid_type","path":["status"],"message":"Required"}]}' }] };
    expect(bugTitle(input)).toBe("[API] Clientes — POST /api/v1/notices/list/acl retorna 400 (campo “status” obrigatório não foi enviado)");
    const d = bugDescription(input);
    expect(d).toContain("Problema de API: a chamada POST /api/v1/notices/list/acl");
    expect(d).toContain("campo “status” obrigatório não foi enviado");
  });
  it("erro que não é de rede: título traz o cenário e o sintoma", () => {
    const t = bugTitle({ ...base, label: "FRONT-END", errorMessage: "Timeout 10000ms exceeded.\nwaiting for getByRole('button', { name: 'Salvar' })" });
    expect(t.startsWith("[FRONT-END] Clientes — Cadastrar cliente com dados válidos: ")).toBe(true);
    expect(bugTitleStarts("Clientes", "falha", "FRONT-END")).toContain("[API] Clientes — ");
  });

  it("módulo vazio vira [Geral] e colchetes no nome são removidos", () => {
    expect(moduleLabel(null)).toBe("Geral");
    expect(moduleLabel("[x] y")).toBe("x y");
    expect(bugTitleHead(undefined, "Teste")).toBe("[Geral] Teste");
  });

  it("regressão visual tem título próprio e não se confunde com falha funcional", () => {
    const t = bugTitle({ ...base, visualDiffPercent: 12 });
    expect(t).toContain("Clientes — Regressão visual: ");
    expect(t).toContain("12% diferente");
    expect(bugTitleHead("clientes", "Teste", "visual")).not.toBe(bugTitleHead("clientes", "Teste", "falha"));
  });

  it("passo a passo numerado, com acesso ao sistema quando o primeiro passo não é de acesso", () => {
    const s = bugSteps({ ...base, steps: [{ action: "Clicar em Salvar", expected: "Salva" }, { action: "Fechar", expected: "Fecha" }] });
    expect(s.split("\n")[0]).toBe("1. Acessar https://app.test");
    expect(s).toContain("2. Clicar em Salvar");
    expect(s).toContain("Esperado neste passo: Salva");
    expect(s).not.toContain("Esperado neste passo: Fecha"); // o último esperado aparece em "Como deveria ser"
    expect(bugSteps(base).split("\n")[0]).toBe("1. Acessar a tela de Clientes");
  });

  it("como deveria ser = último esperado; sem esperado, usa o título", () => {
    expect(bugExpected(base)).toBe('A mensagem "Cliente salvo" aparece');
    expect(bugExpected({ ...base, steps: [] })).toContain("Cadastrar cliente com dados válidos");
  });

  it("como está: traduz timeout do Playwright e esconde stack trace", () => {
    const msg = "page.waitForSelector: Timeout 30000ms exceeded.\nCall log:\n  - waiting for getByText('Cliente salvo')\n    at /app/x.js:10:5";
    const d = describeActual({ errorMessage: msg });
    expect(d.symptom).toBe("texto “Cliente salvo” não apareceu");
    expect(d.actual).toContain("Esperei 30 s");
    expect(d.actual).toContain("Cliente salvo");
    expect(d.actual).not.toContain("at /app");
  });

  it("como está: erro 5xx, JS no console e mensagem simples", () => {
    expect(bugActual({ ...base, networkErrors: [{ url: "https://app.test/api/x?id=1", status: 503 }] })).toContain("HTTP 503 em /api/x");
    expect(describeActual({ errorMessage: "expect(received).toBe(expected)", consoleLogs: ["Uncaught TypeError: x is undefined"] }).symptom).toBe("erro de JavaScript na tela");
    expect(describeActual({ errorMessage: "\u001b[31mErro: valor inválido\u001b[0m" }).symptom).toBe("Erro: valor inválido");
  });

  it("descrição completa tem todas as seções, em ordem, e sem inventar evidência", () => {
    const d = bugDescription({ ...base, errorMessage: "Timeout 10000ms exceeded.", probableCause: "Indícios:\n- x", suggestedFix: "ver log", attempts: 3, evidence: { screenshot: "/uploads/a.png" } });
    const order = ["RESUMO", "PASSOS PARA REPRODUZIR", "COMO DEVERIA SER", "COMO ESTÁ", "EVIDÊNCIAS", "CAUSA PROVÁVEL E ONDE INVESTIGAR", "SUGESTÃO"];
    let at = -1;
    for (const h of order) {
      const i = d.indexOf(h);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(d).toContain("Reproduzido em 3 de 3 tentativas");
    expect(d).toContain("Severidade: Alta");
    expect(d).toMatch(/Print: https?:\/\/[^ ]+\/uploads\/a.png/);
    expect(bugDescription({ ...base, errorMessage: "x" })).not.toContain("EVIDÊNCIAS");
  });

  it("falha por causa do teste vem com aviso de confirmação manual", () => {
    expect(bugDescription({ ...base, errorMessage: "x", category: "teste" })).toContain("próprio teste");
  });
});

describe("achados das verificações do robô", () => {
  it("usa o que foi achado como sintoma e como estado atual", () => {
    const d = describeActual({ errorMessage: 'Esperado "", recebido "celular 375×667: rolagem horizontal: o conteúdo tem 1008px numa tela de 375px | tablet 768×1024: elemento cortado: table passa da borda"' });
    expect(d.symptom).toContain("celular 375×667: rolagem horizontal");
    expect(d.actual).toContain("tablet 768×1024");
    expect(d.actual).not.toContain(" | ");
  });
});

import { isMobileTest as isMob, bugTitle as bt2, bugDescription as bd2 } from "../src/services/bug-writer";
describe("bug mobile", () => {
  const msg = 'Esperado "", recebido "celular 375×667: tabela ultrapassa a tela | tablet 768×1024: botão pequeno"';
  it("detecta e marca [MOBILE] no título", () => {
    expect(isMob("Celular e tablet", null, null)).toBe(true);
    expect(isMob("Login", "await auditResponsive(375, 667)", null)).toBe(true);
    expect(isMob("Login", "x", "falhou")).toBe(false);
    const t = bt2({ module: "Usuários", testTitle: "Celular e tablet — /usuarios", severity: "MAJOR", priority: "HIGH", errorMessage: msg, mobile: true });
    expect(t.startsWith("[MOBILE] Usuários — ")).toBe(true);
  });
  it("descreve as medidas de tela", () => {
    const d = bd2({ module: "Usuários", testTitle: "t", severity: "MAJOR", priority: "HIGH", errorMessage: msg, mobile: true });
    expect(d).toContain("celular 375×667");
    expect(d).toContain("tablet 768×1024");
  });
});

import { testLabel as tl } from "../src/services/bug-writer";
describe("tipo do teste no título", () => {
  it("identifica pelo tag/título", () => {
    expect(tl("Página /x — carrega em até 4s", ["autopilot", "performance"])).toBe("PERFORMANCE");
    expect(tl("Página /x — sem problemas graves de acessibilidade", ["acessibilidade"])).toBe("ACESSIBILIDADE");
    expect(tl("GET /usuarios", ["autopilot", "api"])).toBe("API");
    expect(tl("Página /x — funciona em celular e tablet", ["responsivo"])).toBe("MOBILE");
    expect(tl("Login — rejeita senha incorreta", ["autopilot"])).toBe(null);
  });
  it("coloca o rótulo no título e no resumo", () => {
    const i = { module: "Home", testTitle: "Página /x — carrega em até 4s", severity: "MINOR", priority: "LOW", errorMessage: "Tempo 9s", label: "PERFORMANCE" };
    expect(bt2(i).startsWith("[PERFORMANCE] Home — ")).toBe(true);
    expect(bd2(i)).toContain("Problema de desempenho");
  });
});

describe("URL da tela no bug", () => {
  it("aparece no ambiente", () => {
    const d = bd2({ module: "Home", testTitle: "t", severity: "MAJOR", priority: "HIGH", errorMessage: "x", pageUrl: "https://x.com/usuarios" });
    expect(d).toContain("na tela /usuarios");
  });
});

describe("validação humana no bug", () => {
  it("descrição traz o aviso", () => {
    expect(bd2({ module: "Home", testTitle: "t", severity: "MAJOR", priority: "HIGH", errorMessage: "x" })).toContain("reproduza manualmente antes de corrigir");
  });
});

describe("título descreve o problema, não o esperado", () => {
  it("acessibilidade e carregamento", () => {
    const { bugTitleHead, bugTitleHeads } = require("../src/services/bug-writer");
    expect(bugTitleHead("Perfil", "Página /perfil — sem problemas graves de acessibilidade", "falha", "ACESSIBILIDADE")).toBe("[Perfil] [ACESSIBILIDADE] Página /perfil — problemas graves de acessibilidade");
    expect(bugTitleHead("Perfil", "Página /x — carrega sem erros")).toBe("[Perfil] Página /x — erro ao carregar");
    expect(bugTitleHeads("Perfil", "Página /x — carrega sem erros")).toHaveLength(2);
  });
});

describe("acessibilidade em linguagem comum", () => {
  it("traduz as regras do axe e resume no título", () => {
    const msg = 'Esperado "", recebido "color-contrast (serious): 3 elemento(s) | button-name (critical): 1 elemento(s) | label (critical): 8 elemento(s)"';
    const d = describeActual({ errorMessage: msg });
    expect(d.symptom).toBe("3 tipo(s) de problema, 2 crítico(s)");
    expect(d.actual).toContain("Contraste insuficiente entre texto e fundo (difícil de ler) — sério, 3 elemento(s) [color-contrast]");
    expect(d.actual).toContain("Botão sem texto ou nome acessível — crítico, 1 elemento(s)");
  });
});

describe("aponta o ponto específico da falha", () => {
  it("mensagem própria do teste vira sintoma", () => {
    const msg = 'Resultado esperado não ocorreu: Mensagem "Startup cadastrada com sucesso" é exibida\n\nExpected: true\nReceived: false';
    const d = describeActual({ errorMessage: msg });
    expect(d.symptom).toBe('o esperado não aconteceu: mensagem "Startup cadastrada com sucesso" é exibida');
    expect(d.actual).toContain("Startup cadastrada com sucesso");
  });
  it("locators em português", () => {
    const { humanLocator } = require("../src/services/bug-writer");
    expect(humanLocator("locator('button:has-text(\"Salvar\")').first()")).toBe("botão “Salvar”");
    expect(humanLocator("getByRole('button', { name: 'Cadastrar' })")).toBe("botão “Cadastrar”");
    expect(humanLocator("getByLabel('E-mail')")).toBe("campo “E-mail”");
    expect(humanLocator("locator('text=Salvo com sucesso').first()")).toBe("texto “Salvo com sucesso”");
    expect(humanLocator("locator('xyz')")).toBeNull();
  });
});

import { scriptActions } from "../src/services/script-steps";
describe("passo a passo a partir do script executado", () => {
  const script = [
    'await page.goto(BASE_URL + "/usuarios");',
    'await page.click("role=button[name=\\"Novo usuário\\"]");',
    'await page.getByLabel("E-mail").fill("a@b.com");',
    'await page.fill("input[name=\\"senha\\"]", "Abc@123");',
    'await page.getByRole("button", { name: "Pré-cadastrar" }).click();',
  ].join("\n");
  it("lista acessar, clicar no botão, preencher e clicar", () => {
    expect(scriptActions(script)).toEqual([
      "Acessar /usuarios",
      "Clicar no botão “Novo usuário”",
      "Preencher o campo “E-mail” com “a@b.com”",
      "Preencher o campo “senha” com “••••••”",
      "Clicar no botão “Pré-cadastrar”",
    ]);
  });
  it("o bug usa os cliques do script quando o caso só tinha 'Acessar'", () => {
    const s = bugSteps({ module: "Permissões", testTitle: "t", severity: "MAJOR", priority: "HIGH", steps: [{ action: "Acessar /usuarios" }], script } as any);
    expect(s).toContain("2. Clicar no botão “Novo usuário”");
    expect(s).toContain("5. Clicar no botão “Pré-cadastrar”");
  });
});

import { accessLink, preconditionLines } from "../src/services/bug-writer";
describe("link de acesso e pré-condições", () => {
  it("link: tela da falha > sistema + caminho > acessar do script", () => {
    expect(accessLink({ pageUrl: "https://x.com/usuarios", baseUrl: "https://x.com" })).toBe("https://x.com/usuarios");
    expect(accessLink({ baseUrl: "https://x.com/", startPath: "/startups" })).toBe("https://x.com/startups");
    expect(accessLink({ baseUrl: "https://x.com", script: 'await page.goto(BASE_URL + "/editais");' })).toBe("https://x.com/editais");
  });
  it("pré-condições: as do caso + perfil + ambiente", () => {
    const l = preconditionLines({ preconditions: "Ter um edital aberto; Startup cadastrada", access: { profile: "admin" } as any, baseUrl: "https://x.com" });
    expect(l).toEqual(["Ter um edital aberto", "Startup cadastrada", "Estar logado com o perfil admin (login em “Dados para testar”)", "Ambiente no ar: https://x.com"]);
    const d = bugDescription({ module: "M", testTitle: "t", severity: "MAJOR", priority: "HIGH", baseUrl: "https://x.com", startPath: "/a", preconditions: "Ter edital" } as any);
    expect(d).toContain("LINK DE ACESSO\nhttps://x.com/a");
    expect(d).toContain("PRÉ-CONDIÇÕES\n- Ter edital");
  });
});

import { doubtReasons } from "../src/services/bug-writer";
describe("bug a confirmar", () => {
  it("caso da IA, teste duvidoso ou cenário que só abre a tela viram dúvida; chamada com erro de rede não", () => {
    expect(doubtReasons({ title: "x", aiSuggested: true })[0]).toContain("sugerido pela IA");
    expect(doubtReasons({ title: "x", category: "teste" })[0]).toContain("próprio teste");
    const onlyOpens = { title: "Admin — pré-cadastro de Admin não pede startup", script: 'await page.goto(BASE_URL + "/usuarios");', errorMessage: "Timeout 10000ms exceeded." };
    expect(doubtReasons(onlyOpens)[0]).toContain("só abriu a tela");
    expect(doubtReasons({ ...onlyOpens, errorMessage: "HTTP 400 em /api/x", networkErrors: [{ url: "https://x/api/x", status: 400 }] })).toEqual([]);
    expect(doubtReasons({ title: "Cadastrar startup", script: 'await page.goto(BASE_URL + "/a");\nawait page.click("role=button[name=\\"Salvar\\"]");', errorMessage: "Timeout" })).toEqual([]);
  });
  it("título e descrição trazem o aviso", () => {
    const i: any = { module: "Cadastro", label: "FRONT-END", testTitle: "Cadastrar startup", severity: "MAJOR", priority: "HIGH", errorMessage: "Timeout 10000ms exceeded.\nwaiting for getByRole('button', { name: 'Salvar' })", doubts: ["Caso sugerido pela IA: confirme."] };
    expect(bugTitle(i).startsWith("[FRONT-END] Cadastro — [A CONFIRMAR] ")).toBe(true);
    const d = bugDescription(i);
    expect(d).toContain("A CONFIRMAR PELO QA\n- Caso sugerido pela IA");
    expect(bugTitleStarts("Cadastro", "falha", "FRONT-END").some((s) => bugTitle(i).startsWith(s))).toBe(true);
  });
});
