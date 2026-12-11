const store = new Map<string, any>();
jest.mock("../src/config/db", () => ({
  prisma: {
    testData: {
      findUnique: jest.fn(async ({ where }: any) => store.get(where.projectId_kind_name.projectId) || null),
      upsert: jest.fn(async ({ where, create }: any) => { store.set(where.projectId_kind_name.projectId, create); return create; }),
      deleteMany: jest.fn(async ({ where }: any) => { store.delete(where.projectId); return { count: 1 }; }),
    },
  },
}));
import { writesAllowed, loadEnvKind, saveEnvKind } from "../src/services/environment";

describe("tipo de ambiente do projeto", () => {
  beforeEach(() => store.clear());
  it("produção nunca grava; teste sempre pode; auto depende do disparo e do endereço", () => {
    expect(writesAllowed("producao", "manual", "https://hml.x.com")).toBe(false);
    expect(writesAllowed("teste", "agendado", "https://x.com")).toBe(true);
    expect(writesAllowed("auto", "manual", "https://x.com")).toBe(true); // a tela pede confirmação
    expect(writesAllowed("auto", "agendado", "https://x.com")).toBe(false);
    expect(writesAllowed("auto", "webhook", "https://hml.x.com")).toBe(true);
    expect(writesAllowed("auto", undefined, "https://x.com")).toBe(true);
  });
  it("guarda a escolha por projeto e volta ao automático", async () => {
    expect(await loadEnvKind("p1")).toBe("auto");
    expect(await saveEnvKind("p1", "teste")).toBe("teste");
    expect(await loadEnvKind("p1")).toBe("teste");
    expect(await loadEnvKind("p2")).toBe("auto");
    await saveEnvKind("p1", "producao");
    expect(await loadEnvKind("p1")).toBe("producao");
    expect(await saveEnvKind("p1", "qualquer")).toBe("auto");
    expect(await loadEnvKind("p1")).toBe("auto");
  });
});
