jest.mock("../src/config/db", () => ({ prisma: {} }));
import { isNameLikeField, withQaTag } from "../src/services/test-data.service";
describe("qa tag", () => {
  it("prefixa campos de nome", () => {
    expect(withQaTag("Nome da startup", "Acme")).toBe("{{qa_tag}} Acme");
    expect(withQaTag("Título do edital", "X")).toBe("{{qa_tag}} X");
  });
  it("não mexe em e-mail/cpf/senha", () => {
    expect(isNameLikeField("E-mail")).toBe(false);
    expect(isNameLikeField("CPF")).toBe(false);
    expect(withQaTag("Senha", "abc")).toBe("abc");
  });
});
describe("qa tag amplo", () => {
  it("nome de usuário e campos livres", () => {
    expect(withQaTag("Nome do usuário", "Ana")).toBe("{{qa_tag}} Ana");
    expect(withQaTag("Descrição", "texto")).toBe("{{qa_tag}} texto");
    expect(withQaTag("Cargo", "Dev")).toBe("{{qa_tag}} Dev");
  });
  it("formato rígido fica", () => {
    expect(withQaTag("Usuário", "ana")).toBe("ana");
    expect(withQaTag("Telefone", "8399999")).toBe("8399999");
    expect(withQaTag("Cargo", "a@b.com")).toBe("a@b.com");
  });
});
import { DESTRUCTIVE_LABEL } from "../src/services/case-compiler.service";
describe("guarda de itens sem tag", () => {
  it("reconhece ações destrutivas", () => {
    for (const l of ["Excluir", "Editar", "Remover vínculo", "Anular"]) expect(DESTRUCTIVE_LABEL.test(l)).toBe(true);
    for (const l of ["Salvar", "Voltar", "Buscar"]) expect(DESTRUCTIVE_LABEL.test(l)).toBe(false);
  });
});
import { extractNavHints } from "../src/services/case-guide";
describe("dicas de navegação limpas", () => {
  it("ignora _x000D_ e hamburguer", () => {
    const h = extractNavHints(["Acessar /login_x000D_", "Clicar no menu hamburguer", "Clicar em Equipe"]);
    expect(h.urls).toContain("/login");
    expect(h.labels.map((l) => l.toLowerCase())).not.toContain("hamburguer");
    expect(h.labels).toContain("Equipe");
  });
});
import { generateEmailDescartavel } from "../src/services/br-docs";
describe("e-mail descartável com a tag", () => {
  it("começa com a tag do robô", () => {
    expect(generateEmailDescartavel()).toMatch(/^qa-auto\.[a-z0-9]+@/);
  });
});
