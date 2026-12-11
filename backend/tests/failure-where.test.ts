import { describeWhere } from "../src/services/failure-where";

test("erro de API depois de clicar: aponta o clique, a tela e o endpoint", () => {
  const w = describeWhere({
    title: 'Tela /usuarios — clicar em "Novo Integrante" sem erros',
    steps: [{ action: "Acessar /usuarios" }, { action: 'Clicar em "Novo Integrante"' }],
    error: 'Esperado "", recebido "HTTP 400 em https://api.x.gov.br/api/v1/notices/list/acl"',
  });
  expect(w.step).toBe(2);
  expect(w.screen).toBe("/usuarios");
  expect(w.text).toContain("passo 2 de 2");
  expect(w.text).toContain("/notices/list/acl");
  expect(w.text).toContain("HTTP 400");
  expect(w.text).toContain("Os passos 1 funcionaram");
});

test("elemento não encontrado: acha o passo pelo texto citado", () => {
  const w = describeWhere({
    title: "Cadastrar startup",
    steps: [{ action: "Acessar /startups" }, { action: 'Clicar em "Nova Startup"' }, { action: 'Clicar em "Avançar"' }],
    error: 'locator.click: Timeout 15000ms exceeded.\n waiting for getByText("Avançar")',
  });
  expect(w.step).toBe(3);
  expect(w.text).toContain("não encontrou");
  expect(w.text).toContain("Os passos 1–2 funcionaram");
});

test("resultado esperado: acha o passo pelo esperado", () => {
  const w = describeWhere({
    title: "Pré-cadastro",
    steps: [{ action: "Acessar /usuarios" }, { action: "Clicar em Novo Integrante", expected: 'Modal "Pré-cadastrar usuário" abre' }],
    error: 'Resultado esperado não ocorreu: Modal "Pré-cadastrar usuário" abre',
  });
  expect(w.step).toBe(2);
  expect(w.text).toContain("resultado esperado não apareceu");
});

test("sem passos: não inventa", () => {
  const w = describeWhere({ title: "Página /eventos — carrega sem erros", steps: [], error: "Erro JS: Cannot read properties of undefined" });
  expect(w.step).toBeUndefined();
  expect(w.screen).toBe("/eventos");
  expect(w.text).toContain("durante o teste");
});
