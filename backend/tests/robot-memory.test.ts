const rows: any[] = [];
jest.mock("../src/config/db", () => ({
  prisma: {
    testData: {
      findMany: jest.fn(async ({ where }: any) => rows.filter((r) => r.projectId === where.projectId && r.kind === where.kind)),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const k = where.projectId_kind_name;
        const ex = rows.find((r) => r.projectId === k.projectId && r.kind === k.kind && r.name === k.name);
        if (ex) { ex.data = update.data; return ex; }
        const row = { id: String(rows.length + 1), ...create };
        rows.push(row);
        return row;
      }),
    },
  },
}));
import { fingerprint, loadMemory, addIgnore, addRule, applyMemory } from "../src/services/robot-memory.service";
import { findSmells } from "../src/services/screen-smells";
import { reviewScreens } from "../src/services/ai-insights.service";

describe("memória do robô", () => {
  it("falso alarme some das próximas rodadas; o resto continua", async () => {
    const smells = findSmells("Olá, undefined! Total: R$ 0,00 e Camiseta R$ 59,90");
    expect(smells.length).toBe(2);
    await addIgnore("p1", fingerprint("smell", "/carrinho", "undefined"), "undefined em /carrinho");
    const mem = await loadMemory("p1");
    const r = applyMemory(smells, (x) => fingerprint("smell", "/carrinho", x.kind), mem);
    expect(r.suppressed).toBe(1);
    expect(r.kept.map((x) => x.kind)).toEqual(["total-zero"]);
    expect(r.kept[0].fp).toBe("smell:/carrinho:" + fingerprint("smell", "/carrinho", "total-zero").split(":")[2]);
  });
  it("não vaza entre projetos", async () => {
    expect((await loadMemory("outro")).ignored.size).toBe(0);
  });
  it("regras de negócio são guardadas e chegam no prompt da IA", async () => {
    await addRule("p1", "Desconto máximo é 10%");
    await addRule("p1", "Desconto máximo é 10%"); // repetida: não duplica
    const mem = await loadMemory("p1");
    expect(mem.rules).toHaveLength(1);
    process.env.ANTHROPIC_API_KEY = "k";
    const f = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ content: [{ type: "text", text: '{"issues":[]}' }] }) });
    const real = global.fetch;
    global.fetch = f as any;
    await reviewScreens([{ path: "/pedido", title: "Pedido", text: "x".repeat(80) }], 5, mem.rules.map((r) => r.text));
    global.fetch = real;
    delete process.env.ANTHROPIC_API_KEY;
    expect(JSON.parse(f.mock.calls[0][1].body).messages[0].content).toContain("Desconto máximo é 10%");
  });
});
