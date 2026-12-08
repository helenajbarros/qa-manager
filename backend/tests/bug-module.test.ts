const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock("../src/database/connection", () => ({ query: (...a: any[]) => mockQuery(...a), execute: (...a: any[]) => mockExecute(...a), queryOne: jest.fn(), USE_PG: false, initDatabase: jest.fn() }));
import { backfillModules } from "../src/services/bugsService";

const MODS = [{ id: 1, name: "Editais" }, { id: 2, name: "Usuários" }, { id: 3, name: "Notificações" }];
function setup(bugs: { id: number; title: string }[], mods = MODS) {
  mockQuery.mockReset(); mockExecute.mockReset();
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM bugs/.test(sql)) return bugs;
    if (/FROM modules/.test(sql)) return mods;
    if (/INSERT INTO modules/.test(sql)) return [{ id: 99 }];
    return [];
  });
}
describe("módulo pela tag do título", () => {
  it("singular/plural, acento e alias", async () => {
    setup([{ id: 1, title: "[Edital] x" }, { id: 2, title: "[Usuario] y" }, { id: 3, title: "[E-mail] z" }, { id: 4, title: "[Email] w" }]);
    expect(await backfillModules(1)).toBe(4);
    const calls = mockExecute.mock.calls.map((c) => c[1]);
    expect(calls).toEqual([[1, 1], [2, 2], [3, 3], [3, 4]]);
  });
  it("[Mobile] não vira módulo: vale a próxima tag", async () => {
    setup([{ id: 5, title: "[Mobile] [Edital] Ao inserir a data" }, { id: 8, title: "[Mobile] só mobile" }]);
    expect(await backfillModules(1)).toBe(1);
    expect(mockExecute.mock.calls[0][1]).toEqual([1, 5]);
    expect(mockQuery.mock.calls.some((c) => /INSERT INTO modules/.test(c[0]))).toBe(false);
  });
  it("QA-AUTO + tag do módulo", async () => {
    setup([{ id: 9, title: "QA-AUTO [Usuários] erro" }]);
    expect(await backfillModules(1)).toBe(1);
  });
  it("tag desconhecida não cria nada", async () => {
    setup([{ id: 6, title: "[Avaliação] foo" }, { id: 7, title: "sem tag" }]);
    expect(await backfillModules(1)).toBe(0);
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockQuery.mock.calls.some((c) => /INSERT INTO modules/.test(c[0]))).toBe(false);
  });
});
