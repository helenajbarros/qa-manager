const store = new Map<string, any>();
let tcs: any[] = [];
jest.mock("../src/config/db", () => ({
  prisma: {
    project: { findUnique: async () => ({ id: "p1", name: "Meu Sistema", baseUrl: "https://app.test", authLoginUrl: null, authUsername: "a@b.c" }) },
    testCase: { findMany: async () => tcs },
    execution: { findFirst: async () => null },
    testData: {
      findMany: async () => [],
      findUnique: async ({ where }: any) => store.get(`${where.projectId_kind_name.kind}|${where.projectId_kind_name.name}`) || null,
      upsert: async ({ where, update, create }: any) => {
        const k = `${where.projectId_kind_name.kind}|${where.projectId_kind_name.name}`;
        store.set(k, store.has(k) ? { ...store.get(k), ...update } : create);
      },
    },
    autopilotRun: { findFirst: async () => null },
  },
}));
import JSZip from "jszip";
import { diffState, signatures } from "../src/services/export/changes";
import { buildProjectZip, previewExport } from "../src/services/project-export.service";

const tc = (title: string, script: string, module = "Cadastro") => ({ id: title, title, module, automationScript: script, tags: [] });
const readme = async (buf: Buffer, file = "README.md") => {
  const z = await JSZip.loadAsync(buf);
  const name = Object.keys(z.files).find((n) => n.endsWith("/" + file) || n === file);
  return name ? z.file(name)!.async("string") : null;
};

describe("novidades entre exportações (funções puras)", () => {
  it("primeira exportação só registra o total", () => {
    const { entry, state } = diffState(null, [{ title: "A", script: "x" }], "2026-11-17T10:00:00Z");
    expect(entry).toMatchObject({ first: true, total: 1, added: [] });
    expect(Object.keys(state.cases)).toHaveLength(1);
  });

  it("acha novo, alterado e removido; sem mudança não gera entrada", () => {
    const a = diffState(null, [{ title: "A", script: "um" }, { title: "B", script: "dois" }]).state;
    const b = diffState(a, [{ title: "A", script: "um   " }, { title: "B", script: "dois mudou" }, { title: "C", script: "tres" }]);
    expect(b.entry!.added).toEqual(["Geral › C"]);
    expect(b.entry!.changed).toEqual(["Geral › B"]);
    expect(b.entry!.removed).toEqual([]);
    const c = diffState(b.state, [{ title: "A", script: "um" }, { title: "C", script: "tres" }]);
    expect(c.entry!.removed).toEqual(["Geral › B"]);
    const d = diffState(c.state, [{ title: "A", script: "um" }, { title: "C", script: "tres" }]);
    expect(d.entry).toBeNull();
    expect(d.state.history).toHaveLength(c.state.history.length);
  });

  it("títulos repetidos não se confundem", () => {
    const s = signatures([{ title: "X", script: "1" }, { title: "X", script: "2" }]);
    expect(new Set(s.map((x) => x.key)).size).toBe(2);
  });
});

describe("novidades no README do projeto exportado", () => {
  beforeEach(() => store.clear());

  it("1ª exportação, depois novo/alterado, depois sem mudança", async () => {
    tcs = [tc("Login", "await page.goto(BASE_URL + '/a');"), tc("Salvar", "await page.goto(BASE_URL + '/b');")];
    const r1 = await buildProjectZip("p1", { options: { framework: "cypress" } });
    const rd1 = (await readme(r1.buffer))!;
    expect(rd1).toContain("## Novidades desta exportação");
    expect(rd1).toContain("Primeira exportação: 2 teste(s).");
    expect(await readme(r1.buffer, "NOVIDADES.md")).toBeNull();

    tcs = [tc("Login", "await page.goto(BASE_URL + '/a');"), tc("Salvar", "await page.goto(BASE_URL + '/b2');"), tc("Excluir", "await page.goto(BASE_URL + '/c');")];
    const prev = await previewExport("p1");
    expect(prev.news.cypress).toMatchObject({ added: 1, changed: 1, removed: 0 });
    const r2 = await buildProjectZip("p1", { options: { framework: "cypress" } });
    const rd2 = (await readme(r2.buffer))!;
    expect(rd2).toContain("Testes novos (1)");
    expect(rd2).toContain("Cadastro › Excluir");
    expect(rd2).toContain("Testes cujo código mudou (1)");
    expect(rd2).toContain("revise os \"alterados\"");
    expect(await readme(r2.buffer, "NOVIDADES.md")).toContain("Primeira exportação");

    // baixar de novo sem mudar nada: README diz que não mudou, o histórico fica no NOVIDADES.md
    const r3 = await buildProjectZip("p1", { options: { framework: "cypress" } });
    expect(await readme(r3.buffer)).toContain("Nenhuma mudança nos testes");
    expect(await readme(r3.buffer, "NOVIDADES.md")).toContain("Testes novos (1)");
  });

  it("exportação parcial (testes escolhidos) não mexe no histórico", async () => {
    tcs = [tc("Login", "a"), tc("Salvar", "b")];
    await buildProjectZip("p1", { options: { framework: "cypress" } });
    const before = JSON.stringify([...store.entries()]);
    tcs = [tc("Login", "a")];
    const r = await buildProjectZip("p1", { ids: ["Login"], options: { framework: "cypress" } });
    expect(await readme(r.buffer)).not.toContain("Novidades desta exportação");
    expect(JSON.stringify([...store.entries()])).toBe(before);
  });

  it("cada formato tem o seu histórico", async () => {
    tcs = [tc("Login", "a")];
    await buildProjectZip("p1", { options: { framework: "cypress" } });
    const r = await buildProjectZip("p1", { options: { framework: "playwright" } });
    expect(await readme(r.buffer)).toContain("Primeira exportação");
  });
});
