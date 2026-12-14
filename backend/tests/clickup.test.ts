const mockPrisma: any = { integration: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn(), deleteMany: jest.fn() }, bug: { findMany: jest.fn(), update: jest.fn() } };
jest.mock("../src/config/db", () => ({ prisma: mockPrisma }));
import { buildTask, sendBugsToClickup, saveClickup } from "../src/services/clickup.service";
import { encryptSecret } from "../src/utils/secret";

describe("ClickUp", () => {
  const bug = { id: "b1", title: "[Notificações] [API] Listar avisos — HTTP 400", severity: "MAJOR", priority: "HIGH", description: "d", stepsToReproduce: "1. a", expectedResult: "ok", actualResult: "erro", probableCause: "x", suggestedFix: "y", evidenceUrls: ["http://x/print.png"] };
  it("monta a task com prioridade, tags e seções", () => {
    const t = buildTask(bug, "QA-AUTO");
    expect(t.priority).toBe(2);
    expect(t.tags).toEqual(expect.arrayContaining(["qa-auto", "bug", "api", "major"]));
    expect(t.markdown_description).toContain("## Passos para reproduzir");
    expect(t.markdown_description).toContain("http://x/print.png");
  });
  it("rejeita token que não parece do ClickUp", async () => {
    mockPrisma.integration.findFirst.mockResolvedValue(null);
    await expect(saveClickup("p", { token: "abc" })).rejects.toThrow(/pk_/);
  });
  it("envia só o que não foi, grava a URL e pula repetidos", async () => {
    mockPrisma.integration.findFirst.mockResolvedValue({ config: { tokenEnc: encryptSecret("pk_123456789012"), listId: "999" } });
    mockPrisma.bug.findMany.mockResolvedValue([bug, { ...bug, id: "b2", title: "outro", externalIssueUrl: "https://app.clickup.com/t/abc" }]);
    mockPrisma.bug.update.mockResolvedValue({});
    const calls: any[] = [];
    (global as any).fetch = jest.fn(async (url: string, init: any) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ id: "t1", url: "https://app.clickup.com/t/t1" }) }; });
    const r = await sendBugsToClickup("p", ["b1", "b2"], "QA-AUTO");
    expect(r.sent).toHaveLength(1);
    expect(r.skipped).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/list/999/task");
    expect(calls[0].init.headers.Authorization).toBe("pk_123456789012");
    expect(mockPrisma.bug.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { externalIssueUrl: "https://app.clickup.com/t/t1" } });
  });
  it("sem lista escolhida, não envia", async () => {
    mockPrisma.integration.findFirst.mockResolvedValue({ config: { tokenEnc: encryptSecret("pk_123456789012") } });
    await expect(sendBugsToClickup("p", ["b1"], "QA-AUTO")).rejects.toThrow(/lista/i);
  });
});
