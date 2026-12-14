const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock("../src/database/connection", () => ({ query: (...a: any[]) => mockQuery(...a), execute: (...a: any[]) => mockExecute(...a), queryOne: jest.fn(), USE_PG: false }));
import { remove } from "../src/services/modulesService";

beforeEach(() => { mockQuery.mockReset(); mockExecute.mockReset(); });
const count = (n: number) => [{ total: String(n) }];

describe("excluir módulo", () => {
  it("sem casos: exclui direto", async () => {
    mockQuery.mockResolvedValueOnce(count(0));
    await remove(5);
    expect(mockExecute).toHaveBeenCalledWith("UPDATE bugs SET module_id=NULL WHERE module_id=$1", [5]);
    expect(mockExecute).toHaveBeenCalledWith("DELETE FROM modules WHERE id=$1", [5]);
  });
  it("com casos e sem destino: recusa e não mexe em nada", async () => {
    mockQuery.mockResolvedValueOnce(count(34));
    await expect(remove(5)).rejects.toThrow(/Escolha outro módulo/);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("com casos e destino do mesmo projeto: move casos e bugs e exclui", async () => {
    mockQuery.mockResolvedValueOnce(count(34)).mockResolvedValueOnce([{ id: 5, project_id: 1 }, { id: 9, project_id: 1 }]);
    await remove(5, 9);
    expect(mockExecute).toHaveBeenNthCalledWith(1, "UPDATE test_cases SET module_id=$1 WHERE module_id=$2", [9, 5]);
    expect(mockExecute).toHaveBeenNthCalledWith(2, "UPDATE bugs SET module_id=$1 WHERE module_id=$2", [9, 5]);
    expect(mockExecute).toHaveBeenNthCalledWith(4, "DELETE FROM modules WHERE id=$1", [5]);
  });
  it("destino de outro projeto, igual ao módulo ou inexistente: recusa", async () => {
    mockQuery.mockResolvedValueOnce(count(3)).mockResolvedValueOnce([{ id: 5, project_id: 1 }, { id: 9, project_id: 2 }]);
    await expect(remove(5, 9)).rejects.toThrow(/mesmo projeto/);
    mockQuery.mockResolvedValueOnce(count(3)).mockResolvedValueOnce([{ id: 5, project_id: 1 }]);
    await expect(remove(5, 5)).rejects.toThrow(/mesmo projeto/);
    mockQuery.mockResolvedValueOnce(count(3)).mockResolvedValueOnce([{ id: 5, project_id: 1 }]);
    await expect(remove(5, 99)).rejects.toThrow(/mesmo projeto/);
    expect(mockExecute).not.toHaveBeenCalled();
  });
});

import { bulkSetModule } from "../src/services/testCasesService";

describe("distribuir casos por módulo", () => {
  it("move cada caso para o seu módulo e os bugs do caso acompanham", async () => {
    mockQuery.mockResolvedValueOnce([{ id: 1, module_id: 10 }, { id: 2, module_id: 20 }]);
    const r = await bulkSetModule([{ id: 1, module_id: 10 }, { id: 2, module_id: 20 }]);
    expect(r).toEqual({ requested: 2, moved: 2 });
    const sqls = mockExecute.mock.calls.map((c) => c[0] as string);
    expect(sqls.filter((s) => /UPDATE test_cases SET module_id/.test(s))).toHaveLength(2);
    expect(sqls.filter((s) => /UPDATE bugs SET module_id/.test(s))).toHaveLength(2);
    expect(sqls[0]).toMatch(/project_id FROM modules/); // só destino do mesmo projeto
  });
  it("conta como não movido o caso que o banco recusou (outro projeto)", async () => {
    mockQuery.mockResolvedValueOnce([{ id: 1, module_id: 10 }, { id: 2, module_id: 5 }]);
    const r = await bulkSetModule([{ id: 1, module_id: 10 }, { id: 2, module_id: 20 }]);
    expect(r).toEqual({ requested: 2, moved: 1 });
  });
  it("ignora itens incompletos e lista vazia", async () => {
    expect(await bulkSetModule([{ id: 1 } as any, { module_id: 3 } as any])).toEqual({ requested: 0, moved: 0 });
    expect(await bulkSetModule(undefined as any)).toEqual({ requested: 0, moved: 0 });
    expect(mockExecute).not.toHaveBeenCalled();
  });
});

import { resolveRef } from "../src/services/testCasesService";
describe("Código do robô do caso: quem pode mudar", () => {
  it("admin muda e apaga", () => {
    expect(resolveRef("a", "b", "admin")).toBe("b");
    expect(resolveRef("a", "", "admin")).toBe("");
  });
  it("outros perfis (e o Autopilot) só preenchem quando está vazio", () => {
    expect(resolveRef("", "novo", "manager")).toBe("novo");
    expect(resolveRef(null, "novo", "qa")).toBe("novo");
    expect(resolveRef("a", "b", "manager")).toBe("a");
    expect(resolveRef("a", "", "manager")).toBe("a");
  });
  it("sem o campo no corpo, mantém o que existe", () => {
    expect(resolveRef("a", undefined, "manager")).toBe("a");
    expect(resolveRef("a", undefined, "admin")).toBe("a");
    expect(resolveRef(undefined, undefined, "admin")).toBe("");
  });
  it("limpa espaços e limita o tamanho", () => {
    expect(resolveRef("", "  x  ", "admin")).toBe("x");
    expect(resolveRef("", "y".repeat(500), "admin")).toHaveLength(200);
  });
});
