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
    expect(mockExecute).toHaveBeenNthCalledWith(3, "DELETE FROM modules WHERE id=$1", [5]);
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
