import { ensureCaseForExploredPage } from "../src/services/explore-case";

function fakeDb(existing: any[] = []) {
  const created: any[] = [];
  return {
    created,
    testCase: {
      findMany: async (a: any) => existing.filter((t) => t.tags.includes(a.where.tags.has)),
      create: async (a: any) => { const t = { id: "new-1", ...a.data }; created.push(t); return t; },
    },
  };
}
const args = { projectId: "p1", pagePath: "/editais", module: "Editais", url: "https://x.com/editais", errorSummary: "HTTP 500" };

describe("explore-case", () => {
  it("cria o caso quando o cenário não tem nenhum", async () => {
    const db = fakeDb();
    const r = await ensureCaseForExploredPage(db as any, args);
    expect(r).toEqual({ id: "new-1", created: true });
    expect(db.created[0].title).toBe("Página /editais — carrega sem erros");
    expect(db.created[0].tags).toContain("ap-key:ap:smoke:/editais");
    expect(db.created[0].steps[1].expected).toMatch(/HTTP 500/);
  });
  it("reaproveita o caso do gerador (mesma chave) sem duplicar", async () => {
    const db = fakeDb([{ id: "tc-9", tags: ["autopilot", "ap-key:ap:smoke:/editais"] }]);
    const r = await ensureCaseForExploredPage(db as any, args);
    expect(r).toEqual({ id: "tc-9", created: false });
    expect(db.created).toHaveLength(0);
  });
});
