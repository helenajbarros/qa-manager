jest.mock("../src/config/db", () => ({ prisma: {} }));
jest.mock("../src/config/queue", () => ({}));
import { compileCase, buildKnowledge, stepsHash, Knowledge } from "../src/services/case-compiler.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

const kb: Knowledge = {
  pages: [
    { path: "/", title: "Início", fields: [] },
    { path: "/clientes", title: "Clientes", fields: [
      { selector: "#nome", name: "nome", id: "nome", label: "Nome completo", type: "text", visible: true } as any,
      { selector: "#cpf", name: "cpf", id: "cpf", label: "CPF", type: "text", visible: true } as any,
    ] },
  ],
  menu: [{ label: "Clientes", path: "/clientes" }],
};
const rules = new Map();

describe("compileCase", () => {
  it("traduz passos e verificações", () => {
    const r = compileCase({ title: "t", steps: [
      { action: "Acessar a tela de Clientes", expected: "" },
      { action: "Preencher o campo Nome completo com 'Maria'", expected: "" },
      { action: "Preencher o campo CPF", expected: "" },
      { action: "Clicar em Salvar", expected: 'A mensagem "Cliente salvo" aparece' },
    ] }, kb, rules, "http://x");
    expect(r.ok).toBe(true);
    expect(r.script).toContain("page.fill(\"#nome\", \"{{qa_tag}} Maria\")");
    expect(r.script).toContain("{{cpf");
    expect(r.script).toContain("Cliente salvo");
    expect(validateAutomationScript(r.script).ok).toBe(true);
  });
  it("sem resultado esperado verificável: roda, mas marcado como verificação fraca", () => {
    const r = compileCase({ title: "t", steps: [{ action: "Clicar em Salvar", expected: "" }] }, kb, rules, "http://x");
    expect(r.ok).toBe(true);
    expect(r.weak).toBe(true);
    expect(r.assertions).toBe(0);
  });
  it("sem passo entendido e sem resultado esperado: não roda", () => {
    const r = compileCase({ title: "t", steps: [] }, kb, rules, "http://x");
    expect(r.ok).toBe(false);
  });
  it("passo desconhecido vira revisão", () => {
    const r = compileCase({ title: "t", steps: [{ action: "Pensar muito sobre isso tudo agora", expected: 'Aparece "X"' }, { action: "Acessar Financeiro", expected: "" }] }, kb, rules, "http://x");
    expect(r.ok).toBe(false);
    expect(r.notes.length).toBe(2);
  });
  it("negação vira count 0", () => {
    const r = compileCase({ title: "t", steps: [{ action: "Clicar em Fechar", expected: 'O aviso "Erro" não aparece' }] }, kb, rules, "http://x");
    expect(r.script).toContain("count(), ");
  });
  it("hash muda com os passos", () => {
    expect(stepsHash([{ action: "a" }])).not.toBe(stepsHash([{ action: "b" }]));
  });
  it("buildKnowledge", () => {
    expect(buildKnowledge([], "http://x").pages).toEqual([]);
  });
});

describe("e-mail descartável", () => {
  const kb2: Knowledge = { menu: [], pages: [{ path: "/cadastro", title: "Cadastro", fields: [
    { selector: "#email", name: "email", id: "email", label: "E-mail", type: "email", visible: true } as any,
    { selector: "#senha", name: "senha", id: "senha", label: "Senha", type: "password", visible: true } as any,
    { selector: "#codigo", name: "codigo", id: "codigo", label: "Código", type: "text", visible: true } as any,
  ] }] };
  it("cadastro com código por e-mail", () => {
    const r = compileCase({ title: "c", steps: [
      { action: "Acessar Cadastro", expected: "" },
      { action: "Preencher o campo E-mail", expected: "" },
      { action: "Preencher o campo Senha", expected: "" },
      { action: "Clicar em Cadastrar", expected: "" },
      { action: "Ler o código recebido no e-mail", expected: "" },
      { action: "Informar o código no campo Código", expected: "" },
      { action: "Clicar em Confirmar", expected: 'Aparece "Conta ativada"' },
    ] }, kb2, rules, "http://x");
    expect(r.notes).toEqual([]);
    expect(r.script).toContain('page.fill("#email", "{{email_descartavel}}")');
    expect(r.script).toContain('page.fill("#senha", "{{senha_padrao}}")');
    expect(r.script).toContain('lerEmail("{{email_descartavel}}"');
    expect(r.script).toContain('page.fill("#codigo", __codigo)');
    expect(validateAutomationScript(r.script).ok).toBe(true);
  });
  it("código sem ler antes vira revisão", () => {
    const r = compileCase({ title: "c", steps: [{ action: "Informar o código", expected: 'Aparece "x"' }] }, kb2, rules, "http://x");
    expect(r.ok).toBe(false);
  });
});

describe("varredura: rótulos e linhas", () => {
  const kb2: Knowledge = { pages: [], menu: [{ label: "Módulos", path: "/modules" }] };
  it("usa rótulo com fallback e clica na linha", () => {
    const r = compileCase({ title: "t", steps: [
      { action: "Acessar a tela de Módulos", expected: "" },
      { action: "Preencher o campo Nome com 'QA-AUTO x'", expected: "" },
      { action: "Clicar em Editar na linha QA-AUTO x", expected: "" },
      { action: "Resultado esperado do cenário completo", expected: 'O texto "QA-AUTO x" aparece' },
    ] }, kb2, rules, "http://x");
    expect(r.ok).toBe(true);
    expect(r.script).toContain("getByLabel");
    expect(r.script).toContain("following::");
    expect(r.script).toContain("QA-AUTO x");
    expect(validateAutomationScript(r.script).ok).toBe(true);
  });
});

import { splitCompound } from "../src/services/case-compiler.service";
describe("passos escritos numa linha só", () => {
  it("separa por numeração e ponto e vírgula, tira numeração e ignora marcadores de cenário", () => {
    expect(splitCompound("1. Navegar ate Documentos; 2. Clicar no documento")).toEqual(["Navegar ate Documentos", "Clicar no documento"]);
    expect(splitCompound("1. Acessar Menu Editais 2. Clicar em Cadastrar edital 3. Salvar")).toEqual(["Acessar Menu Editais", "Clicar em Cadastrar edital", "Salvar"]);
    expect(splitCompound("3- Clicar no botão de 'Cancelar'")).toEqual(["Clicar no botão de 'Cancelar'"]);
    expect(splitCompound("— Início do cenário: Login —")).toEqual([]);
    expect(splitCompound("Clicar em Salvar")).toEqual(["Clicar em Salvar"]);
  });
  it("entende 'Navegar até X no Menu Lateral' e usa o esperado só no último passo", () => {
    const kb2: Knowledge = { pages: [{ path: "/eventos", title: "Eventos", fields: [] }], menu: [{ label: "Eventos", path: "/eventos" }] };
    const r = compileCase({ title: "t", steps: [{ action: "1. Navegar ate Eventos no Menu Lateral; 2. Clicar em Novo", expected: 'O texto "Eventos" aparece' }] }, kb2, rules, "http://x");
    expect(r.notes.filter((n) => /não achei a tela/.test(n.reason))).toEqual([]);
    expect(r.script).toContain("/eventos");
    expect(r.assertions).toBeGreaterThan(0);
  });
});

describe("confirmar", () => {
  it("'Confirmar exclusao' clica no botão de confirmação da janela", () => {
    const r = compileCase({ title: "t", steps: [{ action: "Acessar a tela de Clientes", expected: "" }, { action: "Confirmar exclusao", expected: 'A mensagem "Cliente excluído" aparece' }] }, kb, rules, "http://x");
    expect(r.ok).toBe(true);
    expect(r.script).toContain("getByRole('button'");
    expect(validateAutomationScript(r.script).ok).toBe(true);
  });
});

describe("passos soltos do importador", () => {
  it("entende 'Menu > Excluir > Sim', botões soltos e 'Prosseguir e Voltar'", () => {
    expect(splitCompound("3. Menu > Excluir > Sim")).toEqual(["Menu", "Excluir", "Sim"]);
    const r = compileCase({ title: "t", steps: [{ action: "Acessar a tela de Clientes", expected: "" }, { action: "1. Salvar; 2. Prosseguir e Voltar; 3. Modal Upload; 4. Deixar campo Nome em branco", expected: 'O texto "Clientes" aparece' }] }, kb, rules, "http://x");
    expect(r.notes).toEqual([]);
    expect(r.script).toContain("fill(");
    expect(validateAutomationScript(r.script).ok).toBe(true);
  });
});
