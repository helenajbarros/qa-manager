/**
 * Integração do Autopilot com banco falso em memória: cobre o caminho real startAutopilot → runAutopilot
 * (opções gravadas, herança no agendamento, aprendizado entre rodadas, reexecução dos testes salvos).
 */
const db: any = { runs: [] as any[], cases: [] as any[], execs: [] as any[] };
let seq = 0;
const id = (p: string) => `${p}${++seq}`;
const hasTag = (tc: any, t: string) => (tc.tags || []).includes(t);

function matchCase(tc: any, w: any = {}): boolean {
  if (w.projectId && tc.projectId !== w.projectId) return false;
  if (w.tags?.has && !hasTag(tc, w.tags.has)) return false;
  if (w.NOT?.tags?.has && hasTag(tc, w.NOT.tags.has)) return false;
  if (w.isAutomated !== undefined && !!tc.isAutomated !== w.isAutomated) return false;
  if (w.status?.not && tc.status === w.status.not) return false;
  if (w.automationScript?.not === null && !tc.automationScript) return false;
  return true;
}

jest.mock("../src/config/db", () => ({
  prisma: {
    project: { findUnique: async () => ({ id: "p1", name: "Demo", baseUrl: "http://app.test", authLoginUrl: null }) },
    apiSpec: { findUnique: async () => null },
    autopilotRun: {
      create: async ({ data }: any) => {
        const r = { id: id("run"), createdAt: new Date(Date.now() + seq), report: null, ...data };
        db.runs.push(r);
        return r;
      },
      findFirst: async ({ where }: any) => {
        const l = [...db.runs].reverse().filter((r) => (!where.status || r.status === where.status) && (!where.NOT?.id || r.id !== where.NOT.id));
        return l[0] || null;
      },
      findMany: async ({ where }: any) => [...db.runs].reverse().filter((r) => (!where.status || r.status === where.status) && (!where.NOT?.id || r.id !== where.NOT.id)),
      findUnique: async ({ where }: any) => db.runs.find((r: any) => r.id === where.id) || null,
      update: async ({ where, data }: any) => Object.assign(db.runs.find((r: any) => r.id === where.id), data),
    },
    testCase: {
      findMany: async ({ where }: any) => db.cases.filter((c: any) => matchCase(c, where)),
      create: async ({ data }: any) => {
        const c = { id: id("tc"), ...data };
        db.cases.push(c);
        return c;
      },
      update: async ({ where, data }: any) => Object.assign(db.cases.find((c: any) => c.id === where.id), data),
    },
    execution: {
      create: async ({ data }: any) => {
        const e = { id: id("ex"), executedAt: new Date(), ...data };
        db.execs.push(e);
        return e;
      },
      findFirst: async ({ where }: any) => [...db.execs].reverse().find((e: any) => e.testCaseId === where.testCaseId && e.status !== "PENDING") || null,
      findMany: async ({ where }: any) => db.execs.filter((e: any) => where.id.in.includes(e.id)),
    },
  },
}));
jest.mock("../src/config/queue", () => ({
  executionQueue: { add: async (_n: string, d: any) => void (db.execs.find((e: any) => e.id === d.executionId).status = "PASSED") },
}));
jest.mock("../src/services/integrations.service", () => ({ notifySlack: async () => {} }));
jest.mock("../src/services/case-learning.service", () => ({ learnFromTestCases: async () => ({ cases: 0, fields: 0 }), generateVariations: async () => [] }));
jest.mock("../src/services/test-data.service", () => ({
  ...jest.requireActual("../src/services/test-data.service"),
  getProjectAuth: async () => null,
  loadCredentials: async () => [],
  loadRules: async () => new Map(),
  learn: async () => 0,
}));

const crawlMock = jest.fn();
jest.mock("../src/services/exploratory.service", () => ({ runExploratoryCrawl: (...a: any[]) => crawlMock(...a) }));

import { startAutopilot } from "../src/services/autopilot.service";

const page = (path: string, extra: any = {}) => ({
  url: "http://app.test" + path,
  title: path,
  consoleErrors: [],
  httpErrors: [],
  apiErrors: [],
  formsFound: 0,
  linksFound: 0,
  formInteractions: [],
  ...extra,
});
const waitDone = async (runId: string) => {
  for (let i = 0; i < 200; i++) {
    const r = db.runs.find((x: any) => x.id === runId);
    if (r.status !== "RUNNING") return r;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error("rodada não terminou");
};

beforeEach(() => {
  db.runs = [];
  db.cases = [];
  db.execs = [];
  crawlMock.mockReset();
});

describe("opções da rodada", () => {
  it("grava regressão completa, preencher e avançar e até 80 páginas", async () => {
    crawlMock.mockResolvedValue({ pages: [page("/")], totalErrors: 0 });
    const run = await startAutopilot("p1", { deep: true, fillAndAdvance: true, maxPages: 60 });
    expect(run.options).toMatchObject({ deep: true, fillAndAdvance: true, maxPages: 60, rerunOnly: false });
    await waitDone(run.id);
    // e repassa ao rastreador
    expect(crawlMock.mock.calls[0][1]).toMatchObject({ deep: true, fillAndAdvance: true, maxPages: 60, maxDepth: 3 });
  });

  it("rodadas agendadas e por webhook repetem a configuração da última rodada", async () => {
    crawlMock.mockResolvedValue({ pages: [page("/")], totalErrors: 0 });
    const first = await startAutopilot("p1", { deep: true, fillAndAdvance: true, maxPages: 50, submitForms: true });
    await waitDone(first.id);
    const sched = await startAutopilot("p1", { trigger: "agendado" });
    expect(sched.options).toMatchObject({ deep: true, fillAndAdvance: true, maxPages: 50, submitForms: true, trigger: "agendado" });
    await waitDone(sched.id);
    const hook = await startAutopilot("p1", { trigger: "webhook" });
    expect(hook.options).toMatchObject({ deep: true, trigger: "webhook" });
  });
});

describe("aprender e retestar", () => {
  const round1 = { pages: [page("/"), page("/clientes", { forms: [{ index: 0, hasPassword: false, fields: [{ selector: '[id="nome"]', tag: "input", type: "text", name: "nome", id: "nome", label: "", placeholder: "", ariaLabel: "", required: false, visible: true }] }] })], totalErrors: 0 };
  const round2 = {
    pages: [
      page("/"),
      page("/clientes", { forms: [{ index: 0, hasPassword: false, fields: [{ selector: '[id="nome"]', tag: "input", type: "text", name: "nome", id: "nome", label: "", placeholder: "", ariaLabel: "", required: false, visible: true }, { selector: '[id="cpf"]', tag: "input", type: "text", name: "cpf", id: "cpf", label: "", placeholder: "", ariaLabel: "", required: false, visible: true }] }] }),
      page("/relatorios"),
    ],
    totalErrors: 0,
  };

  it("guarda o mapa, e na rodada seguinte diz o que é novidade e testa só o que mudou como novo", async () => {
    crawlMock.mockResolvedValueOnce(round1);
    const r1 = await waitDone((await startAutopilot("p1", { maxPages: 20 })).id);
    expect(r1.report.map.pages.map((p: any) => p.path).sort()).toEqual(["/", "/clientes"]);
    expect(r1.report.novelties).toBeNull(); // primeira vez: nada a comparar
    const casesAfter1 = db.cases.length;
    const ids1 = db.cases.map((c: any) => c.id);

    crawlMock.mockResolvedValueOnce(round2);
    const r2 = await waitDone((await startAutopilot("p1", { maxPages: 20 })).id);
    expect(r2.report.novelties.newPages).toEqual(["/relatorios"]);
    expect(r2.report.novelties.newFields).toEqual([{ page: "/clientes", field: "cpf" }]);
    expect(r2.report.warnings.join(" ")).toContain("Novidades desde a última rodada");
    // os testes antigos continuam os mesmos (mesma chave), e há testes novos só da tela nova
    expect(db.cases.length).toBeGreaterThan(casesAfter1);
    for (const old of ids1) expect(db.cases.find((c: any) => c.id === old)).toBeTruthy();
    expect(r2.report.tests.some((t: any) => t.change === "novo" && /relatorios/.test(t.title))).toBe(true);
    expect(r2.report.tests.filter((t: any) => t.change === "novo" && /\/clientes|Página \/ /.test(t.title) && !/cpf/.test(t.title)).length).toBe(0);
  });

  it("'retestar o que já está salvo' roda os testes guardados sem explorar nem apagar nada", async () => {
    crawlMock.mockResolvedValueOnce(round2);
    await waitDone((await startAutopilot("p1", { maxPages: 20 })).id);
    const saved = db.cases.filter((c: any) => hasTag(c, "autopilot")).length;
    crawlMock.mockClear();

    const rerun = await waitDone((await startAutopilot("p1", { rerunOnly: true })).id);
    expect(crawlMock).not.toHaveBeenCalled();
    expect(rerun.report.tests).toHaveLength(saved);
    expect(rerun.report.obsolete).toEqual([]);
    expect(db.cases.every((c: any) => c.status !== "DEPRECATED")).toBe(true);
    expect(rerun.report.warnings.join(" ")).toContain("Reexecução dos testes salvos");
    expect(rerun.report.map.pages).toHaveLength(3); // mantém o mapa aprendido
  });
});
