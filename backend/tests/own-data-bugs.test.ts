jest.mock("../src/config/db", () => ({ prisma: { bug: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() } } }));
import { prisma } from "../src/config/db";
import { deleteFailureInput, reportDeleteFailures } from "../src/services/own-data-bugs";
import { bugDescription } from "../src/services/bug-writer";

const f = { url: "https://x.com/usuarios", text: "QA-AUTO João", kind: "http" as const, detail: "A exclusão respondeu com erro: DELETE /api/usuarios/1 → HTTP 500", http: [{ method: "DELETE", url: "https://x.com/api/usuarios/1", status: 500 }] };

describe("bug de exclusão", () => {
  beforeEach(() => jest.clearAllMocks());
  it("monta o bug com módulo, passos e URL", () => {
    const i = deleteFailureInput(f, "https://x.com", "QA-AUTO");
    expect(i.module).toBe("Usuarios");
    expect(i.steps?.length).toBe(3);
    expect(i.severity).toBe("MAJOR");
  });
  it("cria um bug por tela", async () => {
    (prisma.bug.findFirst as jest.Mock).mockResolvedValue(null);
    const r = await reportDeleteFailures("p1", "https://x.com", [f, { ...f, text: "QA-AUTO Maria" }], "QA-AUTO", ["Usuários"]);
    expect(r.created).toBe(1);
    const data = (prisma.bug.create as jest.Mock).mock.calls[0][0].data;
    expect(data.title).toContain("[Usuários]");
    expect(data.description).toContain("HTTP 500");
    expect(data.description).toContain("reproduza manualmente");
  });
  it("reabre bug já resolvido com nota", async () => {
    (prisma.bug.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "b1", description: "RESUMO\nx", actualResult: "A exclusão respondeu com erro: DELETE /api/usuarios/1 → HTTP 500" });
    const r = await reportDeleteFailures("p1", "https://x.com", [f], "QA-AUTO");
    expect(r.reopened).toBe(1);
    expect((prisma.bug.update as jest.Mock).mock.calls[0][0].data.status).toBe("REOPENED");
  });
});

describe("bug de edição", () => {
  it("usa título Editar e passo de edição", () => {
    const i = deleteFailureInput({ ...f, op: "editar", kind: "persist", detail: "A edição foi salva, mas a lista continua mostrando o valor antigo." }, "https://x.com", "QA-AUTO");
    expect(i.testTitle).toContain("Editar item");
    expect(i.steps?.[2].action).toContain("Editar");
  });
});

describe("print nas falhas de CRUD", () => {
  it("o link do print entra na descrição do bug (seção EVIDÊNCIAS)", () => {
    const f: any = { op: "editar", url: "https://x.test/cycles", text: "QA-AUTO item", kind: "persist", detail: "a lista continua mostrando o valor antigo" };
    const sem = bugDescription(deleteFailureInput(f, "https://x.test", "QA-AUTO"));
    expect(sem).not.toContain("Print:");
    const com = bugDescription(deleteFailureInput(f, "https://x.test", "QA-AUTO", [], "https://drive.google.com/file/d/abc/view"));
    expect(com).toContain("EVIDÊNCIAS");
    expect(com).toContain("Print: https://drive.google.com/file/d/abc/view");
  });
});

describe("dados de acesso nos bugs de CRUD", () => {
  const f: any = { op: "excluir", url: "https://x.test/cycles", text: "QA-AUTO item", kind: "persist", detail: "o item continua na lista" };
  it("perfil e login entram em DADOS PARA TESTAR; senha só quando liberada", () => {
    const com = bugDescription(deleteFailureInput(f, "https://x.test", "QA-AUTO", [], undefined, { profile: "Gestor", username: "gestor@teste.com", password: "senha-de-teste" }));
    expect(com).toContain("DADOS PARA TESTAR");
    expect(com).toContain("Perfil usado no teste: Gestor");
    expect(com).toContain("Login: gestor@teste.com");
    expect(com).toContain("Senha: senha-de-teste");
    const oculta = bugDescription(deleteFailureInput(f, "https://x.test", "QA-AUTO", [], undefined, { profile: "Gestor", username: "gestor@teste.com", password: null }));
    expect(oculta).toContain("Senha: oculta");
    expect(oculta).not.toContain("senha-de-teste");
  });
  it("sem login configurado, não cria a seção", () => {
    expect(bugDescription(deleteFailureInput(f, "https://x.test", "QA-AUTO"))).not.toContain("DADOS PARA TESTAR");
  });
});
