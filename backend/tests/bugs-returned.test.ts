const mockQuery = jest.fn();
jest.mock("../src/database/connection", () => ({ query: (...a: any[]) => mockQuery(...a), execute: jest.fn(), queryOne: jest.fn(), USE_PG: false }));
import { RETURNED_COUNT_SQL, findById } from "../src/services/bugsService";

beforeEach(() => mockQuery.mockReset());

describe("bugs que voltaram", () => {
  it("conta só transições que saem de fixed/closed para um estado aberto", () => {
    expect(RETURNED_COUNT_SQL).toMatch(/action = 'alterou o status'/);
    expect(RETURNED_COUNT_SQL).toMatch(/'fixed → %'/);
    expect(RETURNED_COUNT_SQL).toMatch(/'closed → %'/);
    expect(RETURNED_COUNT_SQL).toMatch(/NOT LIKE '% → fixed'/);
    expect(RETURNED_COUNT_SQL).toMatch(/NOT LIKE '% → closed'/);
  });
  it("a lista e o detalhe do bug trazem returned_count", async () => {
    mockQuery.mockResolvedValue([]);
    await findById(1);
    expect(mockQuery.mock.calls[0][0]).toMatch(/AS returned_count/);
  });
});
