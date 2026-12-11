jest.mock("../src/config/db", () => ({ prisma: {} }));
import { compareRuns } from "../src/services/qa-manager-sync.service";

describe("reteste: comparação entre rodadas", () => {
  const prev = [
    { key: "a", title: "A", status: "FAILED" },
    { key: "b", title: "B", status: "FAILED" },
    { key: "c", title: "C", status: "PASSED" },
    { key: "d", title: "D", status: "PASSED" },
  ];
  const now = [
    { key: "a", title: "A", status: "PASSED" },
    { key: "b", title: "B", status: "FAILED" },
    { key: "c", title: "C", status: "FAILED" },
    { key: "d", title: "D", status: "PASSED" },
    { key: "e", title: "E", status: "FAILED" },
    { key: "f", title: "F", status: "FAILED", category: "ambiente" },
  ];
  it("separa o que passou agora, o que continua falhando, as falhas novas e o que segue passando", () => {
    const r = compareRuns(prev, now);
    expect(r.fixed.map((x) => x.key)).toEqual(["a"]);
    expect(r.still.map((x) => x.key)).toEqual(["b"]);
    expect(r.newFail.map((x) => x.key)).toEqual(["c", "e"]);
    expect(r.stillPassing).toBe(1);
  });
});
