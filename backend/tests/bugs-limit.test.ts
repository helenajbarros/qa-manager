const mockQuery = jest.fn();
jest.mock("../src/database/connection", () => ({
  query: (...a: any[]) => mockQuery(...a), execute: jest.fn(), queryOne: jest.fn(), USE_PG: false,
}));

import { findAll, MAX_BUGS_PER_PAGE } from "../src/services/bugsService";

/** o último LIMIT/OFFSET enviado ao banco: [..., pageSize, offset] */
async function pageSizeFor(limit?: any): Promise<number> {
  mockQuery.mockReset();
  mockQuery.mockImplementation(async (sql: string) => (/COUNT\(\*\)/i.test(sql) ? [{ total: "0" }] : []));
  await findAll({ project_id: 1, limit });
  const rowsCall = mockQuery.mock.calls.find(c => /ORDER BY b\.created_at DESC LIMIT/i.test(String(c[0])))!;
  const params = rowsCall[1] as number[];
  return params[params.length - 2];
}

describe("quantos bugs a lista devolve", () => {
  it("sem limit continua em 50 por página", async () => { expect(await pageSizeFor()).toBe(50); });
  it("a tela de Bugs pede 2000 e recebe 2000 (antes o teto era 100)", async () => {
    expect(MAX_BUGS_PER_PAGE).toBe(2000);
    expect(await pageSizeFor(2000)).toBe(2000);
  });
  it("nunca passa do teto, e limit inválido volta ao padrão", async () => {
    expect(await pageSizeFor(999999)).toBe(2000);
    expect(await pageSizeFor("abc")).toBe(50);
    expect(await pageSizeFor(-5)).toBe(1);
  });
});
