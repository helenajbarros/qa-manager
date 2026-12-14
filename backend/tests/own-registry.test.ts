jest.mock("../src/config/db", () => ({ prisma: {} }));
import { mergeOwn } from "../src/services/own-registry.service";
describe("registro do que o robô criou", () => {
  it("cria, atualiza e marca o que sumiu da tela conferida", () => {
    const a = mergeOwn([], [{ url: "/s", text: "QA-AUTO Startup 1" }, { url: "/s", text: "QA-AUTO Startup 2" }], ["/s"], "r1", "2026-10-26T10:00:00Z");
    expect(a).toHaveLength(2);
    const b = mergeOwn(a, [{ url: "/s", text: "QA-AUTO Startup 1" }], ["/s"], "r2", "2026-10-26T11:00:00Z");
    expect(b.find((x) => x.text.includes("Startup 1"))!.gone).toBe(false);
    expect(b.find((x) => x.text.includes("Startup 1"))!.firstSeen).toBe("2026-10-26T10:00:00Z");
    expect(b.find((x) => x.text.includes("Startup 2"))!.gone).toBe(true);
  });
  it("não marca como sumido o que está em tela não conferida", () => {
    const a = mergeOwn([], [{ url: "/x", text: "QA-AUTO A" }], ["/x"], "r1");
    const b = mergeOwn(a, [], ["/outra"], "r2");
    expect(b[0].gone).toBeFalsy();
  });
});
