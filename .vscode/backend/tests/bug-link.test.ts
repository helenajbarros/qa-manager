const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock("../src/database/connection", () => ({ query: (...a: any[]) => mockQuery(...a), execute: (...a: any[]) => mockExecute(...a), queryOne: jest.fn(), USE_PG: false, initDatabase: jest.fn() }));
import { linkToExecution } from "../src/services/bugsService";

beforeEach(() => { mockQuery.mockReset(); mockExecute.mockReset(); });

describe("linkToExecution", () => {
  it("sem caso de teste não faz nada", async () => {
    expect(await linkToExecution(1, null)).toBe(0);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it("com ciclo: consulta só aquele ciclo e marca failed", async () => {
    mockQuery.mockResolvedValue([{ id: 9 }]);
    expect(await linkToExecution(5, 3, 7)).toBe(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([3, 7]);
    expect(mockQuery.mock.calls[0][0]).toMatch(/e\.bug_id IS NULL/);
    expect(mockExecute).toHaveBeenCalledWith(expect.stringMatching(/status='failed', bug_id=\$1/), [5, 9]);
  });
  it("sem ciclo: só o ativo mais recente, sem passed", async () => {
    mockQuery.mockResolvedValue([{ id: 4 }]);
    await linkToExecution(5, "3");
    const sql = mockQuery.mock.calls[0][0];
    expect(sql).toMatch(/LIMIT 1/); expect(sql).toMatch(/!= 'passed'/); expect(sql).toMatch(/c\.status = 'active'/);
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });
  it("nada encontrado: não atualiza", async () => {
    mockQuery.mockResolvedValue([]);
    expect(await linkToExecution(5, 3)).toBe(0);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("erro no banco não quebra a criação do bug", async () => {
    mockQuery.mockRejectedValue(new Error("x"));
    expect(await linkToExecution(5, 3)).toBe(0);
  });
});
