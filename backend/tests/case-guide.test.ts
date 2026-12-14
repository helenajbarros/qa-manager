import { extractNavHints } from "../src/services/case-guide";

describe("extractNavHints", () => {
  it("pega menus e telas citados nos passos", () => {
    const h = extractNavHints([
      "Acessar o menu Startups",
      'Clicar em "Editais de financiamento"',
      "Ir para a tela de Usuários",
      "Abrir /eventos",
      "Acessar https://app.exemplo.com/documentos",
    ]);
    expect(h.labels).toEqual(expect.arrayContaining(["Startups", "Editais de financiamento", "Usuários"]));
    expect(h.urls).toEqual(expect.arrayContaining(["/eventos", "https://app.exemplo.com/documentos"]));
  });
  it("ignora botões de ação e palavras genéricas", () => {
    const h = extractNavHints(["Clicar em Salvar", "Clicar em Excluir", "Acessar o Login", "Clicar no botão Entrar"]);
    expect(h.labels).toEqual([]);
  });
  it("não repete", () => {
    const h = extractNavHints(["Acessar o menu Startups", "Clicar em Startups"]);
    expect(h.labels).toEqual(["Startups"]);
  });
});
