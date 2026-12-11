const store = new Map<string, any>();
const cases: any[] = [];
jest.mock("../src/config/db", () => ({
  prisma: {
    testData: {
      findUnique: jest.fn(async ({ where }: any) => store.get(where.projectId_kind_name.projectId) || null),
      upsert: jest.fn(async ({ where, create }: any) => { store.set(where.projectId_kind_name.projectId, create); return create; }),
      deleteMany: jest.fn(async ({ where }: any) => { store.delete(where.projectId); return { count: 1 }; }),
    },
    testCase: { findMany: jest.fn(async () => cases), updateMany: jest.fn(async () => ({ count: 1 })) },
  },
}));
import { prisma } from "../src/config/db";
import { renameModule, deleteModule, loadAliases, loadRegistered, applyScope, listModules, loadExcluded, saveExcluded, loadLinks, saveLinks } from "../src/services/retest-scope";

describe("escopo do reteste", () => {
  beforeEach(() => { store.clear(); cases.length = 0; });

  it("sem módulos desmarcados, roda tudo", () => {
    const items = [{ tc: { module: "Clientes" } }, { tc: { module: null } }];
    const r = applyScope(items, []);
    expect(r.run).toHaveLength(2);
    expect(r.skipped).toHaveLength(0);
  });

  it("pula só os módulos desmarcados (sem módulo = Geral)", () => {
    const items = [{ tc: { module: "Clientes" } }, { tc: { module: "Relatórios" } }, { tc: { module: undefined } }];
    const r = applyScope(items, ["Relatórios", "Geral"]);
    expect(r.run.map((i) => i.tc.module)).toEqual(["Clientes"]);
    expect(r.skipped).toHaveLength(2);
  });

  it("guarda só os excluídos, sem duplicar, e limpa quando tudo volta a ser marcado", async () => {
    expect(await saveExcluded("p1", ["A", " A ", "", "B"])).toEqual(["A", "B"]);
    expect(await loadExcluded("p1")).toEqual(["A", "B"]);
    expect(await saveExcluded("p1", [])).toEqual([]);
    expect(await loadExcluded("p1")).toEqual([]);
  });

  it("lista módulos com contagem e marca os desmarcados; módulo novo entra marcado", async () => {
    cases.push({ module: "Clientes" }, { module: "Clientes" }, { module: "Relatórios" }, { module: null });
    await saveExcluded("p1", ["Relatórios", "Antigo"]);
    const list = await listModules("p1");
    expect(list.find((m) => m.name === "Clientes")).toEqual({ name: "Clientes", count: 2, retest: true });
    expect(list.find((m) => m.name === "Relatórios")!.retest).toBe(false);
    expect(list.find((m) => m.name === "Geral")!.count).toBe(1);
    expect(list.find((m) => m.name === "Antigo")).toEqual({ name: "Antigo", count: 0, retest: false });
  });
});

describe("applyScope não altera a lista original", () => {
  it("devolve cópia mesmo sem exclusões", () => {
    const items = [{ tc: { module: "A" } }];
    const r = applyScope(items, []);
    r.run.length = 0;
    expect(items).toHaveLength(1);
  });
});

describe("ligações entre módulos", () => {
  beforeEach(() => store.clear());
  it("guarda ligações sem duplicar nem ligar módulo a ele mesmo, e não apaga o escopo", async () => {
    await saveExcluded("p2", ["A"]);
    const l = await saveLinks("p2", [{ from: "X", to: "Y" }, { from: "X", to: "Y" }, { from: "Z", to: "Z" }, { from: "", to: "Y" }]);
    expect(l).toEqual([{ from: "X", to: "Y" }]);
    expect(await loadLinks("p2")).toEqual([{ from: "X", to: "Y" }]);
    expect(await loadExcluded("p2")).toEqual(["A"]);
    await saveExcluded("p2", []);
    expect(await loadLinks("p2")).toEqual([{ from: "X", to: "Y" }]);
  });
});

import { loadAutoImpact, saveAutoImpact } from "../src/services/retest-scope";
describe("reteste ampliado: preferência", () => {
  beforeEach(() => store.clear());
  it("padrão é ligado; desligar guarda e ligar de novo limpa", async () => {
    expect(await loadAutoImpact("p3")).toBe(true);
    await saveAutoImpact("p3", false);
    expect(await loadAutoImpact("p3")).toBe(false);
    await saveAutoImpact("p3", true);
    expect(store.has("p3")).toBe(false);
  });
});

describe("renomear e excluir módulo", () => {
  beforeEach(() => { store.clear(); cases.length = 0; jest.clearAllMocks(); });

  it("renomeia nos casos, no escopo, nas ligações e vira apelido", async () => {
    await saveExcluded("p", ["Docs"]);
    await saveLinks("p", [{ from: "Docs", to: "Home" }]);
    await renameModule("p", "Docs", "Documentos");
    expect((prisma.testCase.updateMany as jest.Mock).mock.calls[0][0]).toEqual({ where: { projectId: "p", module: "Docs" }, data: { module: "Documentos" } });
    expect(await loadExcluded("p")).toEqual(["Documentos"]);
    expect(await loadLinks("p")).toEqual([{ from: "Documentos", to: "Home" }]);
    expect((await loadAliases("p")).Docs).toBe("Documentos");
  });

  it("excluir move os casos para Geral, sem apagar, e limpa o escopo", async () => {
    await saveExcluded("p", ["Velho"]);
    await saveLinks("p", [{ from: "Velho", to: "Home" }]);
    await deleteModule("p", "Velho");
    expect((prisma.testCase.updateMany as jest.Mock).mock.calls[0][0].data).toEqual({ module: "Geral" });
    expect(await loadExcluded("p")).toEqual([]);
    expect(await loadLinks("p")).toEqual([]);
    expect((await loadAliases("p")).Velho).toBe("Geral");
    await expect(deleteModule("p", "Geral")).rejects.toThrow();
  });

  it("não aceita nome vazio", async () => {
    await expect(renameModule("p", "A", " ")).rejects.toThrow();
    expect(await loadRegistered("p")).toEqual([]);
  });
});
