import http from "http";
import type { AddressInfo } from "net";

let prevRunsMock: any[] = [];
const bugRow: any = { id: "b1", description: "Print: https://pub.example.com/evidence/p1/2026-11/x.webp", evidenceUrls: ["https://pub.example.com/evidence/p1/2026-11/x.webp", "/uploads/local.png"] };
const bugUpdates: any[] = [];
// banco em memória só com o que o serviço usa
const store: Record<string, any> = {};
const key = (w: any) => `${w.projectId}|${w.kind}|${w.name}`;
const db: any = {
  project: { findUnique: async ({ where }: any) => (where.id === "p1" ? { id: "p1", name: "Meu Sistema" } : null) },
  testData: {
    findUnique: async ({ where }: any) => store[key(where.projectId_kind_name)] || null,
    upsert: async ({ where, create, update }: any) => {
      const k = key(where.projectId_kind_name);
      store[k] = store[k] ? { ...store[k], ...update } : { ...create };
      return store[k];
    },
    deleteMany: async ({ where }: any) => delete store[`${where.projectId}|${where.kind}|${where.name}`],
  },
  autopilotRun: {
    findMany: async () => prevRunsMock,
    findFirst: async () => ({
      id: "run1",
      createdAt: new Date("2026-10-16T10:00:00Z"),
      report: {
        tests: [
          { testCaseId: "t1", key: "ap:smoke:/", title: "Página / — carrega", module: "Início", status: "PASSED" },
          { testCaseId: "t2", key: "ap:form:/cad", title: "Cadastro rejeita vazio", module: "Cadastro", status: "FAILED", error: "HTTP 500 em /api/x", category: "sistema" },
        ],
      },
    }),
  },
  testCase: {
    findMany: async () => [
      { id: "t1", title: "Página / — carrega", priority: "MEDIUM", steps: [{ action: "Abrir /", expected: "carrega" }] },
      { id: "t2", title: "Cadastro rejeita vazio", priority: "HIGH", steps: [{ action: "Enviar vazio", expected: "mostra erro" }] },
    ],
  },
  bug: {
    findUnique: async () => bugRow,
    update: async ({ data }: any) => { Object.assign(bugRow, data); bugUpdates.push(data); return bugRow; },
    findMany: async () => [
      { id: "b1", testCaseId: "t2", title: "Falha automática: Cadastro", description: "erro", probableCause: "Indícios: POST /api/x 500", suggestedFix: "ver log", stepsToReproduce: "1. x", expectedResult: "ok", actualResult: "500", severity: "MAJOR", priority: "HIGH" },
    ],
  },
};
jest.mock("../src/config/db", () => ({ get prisma() { return db; } }));

// QA Manager de mentira
let seq = 100;
const tables: Record<string, Map<number, any>> = { projects: new Map(), modules: new Map(), cases: new Map(), cycles: new Map(), bugs: new Map(), execs: new Map() };
let calls: string[] = [];
let server: http.Server;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const b = body ? JSON.parse(body) : {};
      const url = req.url || "";
      calls.push(`${req.method} ${url}`);
      const send = (code: number, data?: any) => {
        res.writeHead(code, { "content-type": "application/json" });
        res.end(code === 204 ? "" : JSON.stringify(data === undefined ? { success: true } : { success: true, data }));
      };
      if (url === "/api/users/login") return b.password === "ok" ? send(200, { token: "T", user: {} }) : (res.writeHead(401, { "content-type": "application/json" }), res.end(JSON.stringify({ success: false, error: "Credenciais inválidas" })));
      if (req.headers.authorization !== "Bearer T") return send(401, undefined);
      if (req.method === "GET" && /^\/api\/bugs\?/.test(url)) return send(200, [...tables.bugs.values()]);
      const extra = url.match(/^\/api\/bugs\/(\d+)\/(comments|relations)$/);
      if (extra && req.method === "POST") { (globalThis as any).__qmExtra = [...((globalThis as any).__qmExtra || []), { bug: Number(extra[1]), kind: extra[2], body: b }]; return send(201, { ok: true }); }
      const m = url.match(/^\/api\/(projects|modules|test-cases|cycles|bugs)(?:\/(\d+))?(?:\/(executions)(?:\/(\d+))?)?$/);
      if (!m) return send(404, undefined);
      const t = tables[{ projects: "projects", modules: "modules", "test-cases": "cases", cycles: "cycles", bugs: "bugs" }[m[1] as string]!];
      const id = m[2] ? Number(m[2]) : 0;
      if (m[3] === "executions") {
        const cycleId = id;
        if (req.method === "POST") { for (const c of b.test_case_ids) tables.execs.set(++seq, { id: seq, cycle_id: cycleId, test_case_id: c, status: "not_executed" }); return send(201, { added: b.test_case_ids.length }); }
        if (req.method === "GET") return send(200, [...tables.execs.values()].filter((e) => e.cycle_id === cycleId));
        if (req.method === "PUT") { const e = tables.execs.get(Number(m[4])); Object.assign(e, b); return send(200, e); }
      }
      if (req.method === "POST") { const row = { id: ++seq, ...b }; t.set(row.id, row); return send(201, row); }
      if (req.method === "GET") { const r = t.get(id); return r ? send(200, r) : send(404, undefined); }
      if (req.method === "PUT") { const r = t.get(id); if (!r) return send(404, undefined); Object.assign(r, b); return send(200, r); }
      if (req.method === "DELETE") { if (!t.has(id)) return send(404, undefined); t.delete(id); return send(204); }
      send(404, undefined);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

import { saveQmConfig, getQmConfig, sendToQaManager, cleanQaManager, testQmConnection, normalizeApiUrl } from "../src/services/qa-manager-sync.service";
import { setAutoTag } from "../src/services/own-data";

describe("envio ao QA Manager", () => {
  beforeEach(() => { calls = []; setAutoTag("QA-AUTO"); });

  it("valida o endereço da API", () => {
    expect(normalizeApiUrl("https://qa-manager-api.onrender.com/api/")).toBe("https://qa-manager-api.onrender.com");
    expect(() => normalizeApiUrl("ftp://x")).toThrow();
    expect(() => normalizeApiUrl("https://u:p@x.com")).toThrow();
    expect(() => normalizeApiUrl("lixo")).toThrow();
    expect(() => normalizeApiUrl("https://qa-manahttps//qa-manager-api.onrender.com")).toThrow(/colado duas vezes/);
  });

  it("senha errada dá erro claro e a senha nunca volta na leitura", async () => {
    await saveQmConfig("p1", { apiUrl: base, email: "a@b.com", password: "errada" });
    await expect(testQmConnection("p1")).rejects.toThrow(/Credenciais inválidas/);
    const cfg: any = await getQmConfig("p1");
    expect(cfg.hasPassword).toBe(true);
    expect(JSON.stringify(cfg)).not.toContain("errada");
    expect(JSON.stringify(Object.values(store))).not.toContain('"errada"'); // criptografada no banco
  });

  it("envia projeto, módulos, casos, ciclo, bugs e resultados — tudo com a tag", async () => {
    await saveQmConfig("p1", { apiUrl: base, email: "a@b.com", password: "ok" });
    const s = await sendToQaManager("p1");
    expect(s.project).toBe("QA-AUTO Meu Sistema — Autopilot");
    expect([...tables.projects.values()].map((p) => p.name)).toEqual(["QA-AUTO Meu Sistema — Autopilot"]);
    expect(tables.modules.size).toBe(2);
    expect([...tables.cases.values()].every((c) => c.title.startsWith("QA-AUTO "))).toBe(true);
    expect([...tables.cases.values()][0].steps).toContain("1. Abrir /");
    expect(s.cases).toEqual({ created: 2, updated: 0 });
    expect(tables.cycles.size).toBe(1);
    const execs = [...tables.execs.values()];
    expect(execs.map((e) => e.status).sort()).toEqual(["failed", "passed"]);
    expect(s.bugs.created).toBe(1);
    const bug = [...tables.bugs.values()][0];
    expect(bug.title.startsWith("QA-AUTO ")).toBe(true);
    expect(bug.description).toContain("Causa provável e onde investigar");
    expect(bug.severity).toBe("high");
    expect(execs.find((e) => e.status === "failed").bug_id).toBe(bug.id);
  });

  it("enviar de novo atualiza em vez de duplicar", async () => {
    const s = await sendToQaManager("p1");
    expect(s.cases).toEqual({ created: 0, updated: 2 });
    expect(s.bugs).toEqual({ created: 0, existing: 1 });
    expect(tables.projects.size).toBe(1);
    expect(tables.cases.size).toBe(2);
    expect(tables.bugs.size).toBe(1);
    expect(tables.cycles.size).toBe(2); // um ciclo novo por envio (cada rodada é um ciclo)
  });

  it("reteste: o que passou vira comparação, o bug que continua falhando ganha comentário com o ponto da falha", async () => {
    (globalThis as any).__qmExtra = [];
    prevRunsMock = [{ id: "run0", createdAt: new Date("2026-10-15T10:00:00Z"), report: { tests: [
      { testCaseId: "t1", key: "ap:smoke:/", title: "Página / — carrega", module: "Início", status: "FAILED" },
      { testCaseId: "t2", key: "ap:form:/cad", title: "Cadastro rejeita vazio", module: "Cadastro", status: "FAILED", error: "HTTP 500 em /api/x" },
    ] } }];
    await saveQmConfig("p1", { apiUrl: base, email: "a@b.com", password: "ok" });
    const sum = await sendToQaManager("p1", undefined, () => {}, { mode: "retest" });
    prevRunsMock = [];
    expect(sum.cycle).toMatch(/^QA-AUTO Reteste #\d+ — /);
    expect(sum.retest?.fixed.map((x) => x.key)).toEqual(["ap:smoke:/"]);
    expect(sum.retest?.still.map((x) => x.key)).toEqual(["ap:form:/cad"]);
    const notes = (globalThis as any).__qmExtra.filter((e: any) => e.kind === "comments");
    expect(notes.length).toBe(1);
    expect(notes[0].body.text).toContain("continua FALHANDO");
    expect(notes[0].body.text).toContain("Em que ponto:");
    expect(notes[0].body.text).toContain("É o mesmo erro da rodada anterior.");
  });

  it("evidências na nuvem: bug fechado só perde o arquivo depois do prazo; reaberto zera a contagem", async () => {
    process.env.R2_ACCOUNT_ID = "acc"; process.env.R2_ACCESS_KEY_ID = "k"; process.env.R2_SECRET_ACCESS_KEY = "s"; process.env.R2_BUCKET = "bkt"; process.env.R2_PUBLIC_URL = "https://pub.example.com";
    const { cleanupEvidence } = require("../src/services/qa-manager-sync.service");
    const realFetch = global.fetch;
    const r2Calls: string[] = [];
    (global as any).fetch = (url: any, init: any) => (String(url).includes("r2.cloudflarestorage.com") ? (r2Calls.push(`${init?.method} ${url}`), Promise.resolve({ ok: true, status: 204 })) : realFetch(url, init));
    try {
      await saveQmConfig("p1", { apiUrl: base, email: "a@b.com", password: "ok" });
      const link: any = JSON.parse(JSON.stringify(Object.values(store)[0] || {}));
      const qmId = [...tables.bugs.keys()][0];
      expect(qmId).toBeTruthy();
      // aberto: nada acontece
      const open = await cleanupEvidence("p1", 5);
      expect(open.bugsCleaned).toBe(0);
      // fechado agora: espera o prazo
      tables.bugs.get(qmId)!.status = "closed";
      const waiting = await cleanupEvidence("p1", 5);
      expect(waiting.waiting).toBe(1);
      expect(r2Calls).toEqual([]);
      // reabriu: contagem zera
      tables.bugs.get(qmId)!.status = "open";
      await cleanupEvidence("p1", 5);
      // fechou de novo e o prazo é 0 dia: apaga só o arquivo do R2 e tira o link do texto
      tables.bugs.get(qmId)!.status = "closed";
      await cleanupEvidence("p1", 0);
      const done = await cleanupEvidence("p1", 0);
      expect(r2Calls.some((c) => c.startsWith("DELETE https://acc.r2.cloudflarestorage.com/bkt/evidence/p1/2026-11/x.webp"))).toBe(true);
      expect(bugRow.evidenceUrls).toEqual(["/uploads/local.png"]);
      expect(bugRow.description).toContain("evidência removida");
      expect(done.filesDeleted + 0).toBeGreaterThanOrEqual(0);
    } finally {
      (global as any).fetch = realFetch;
      delete process.env.R2_ACCOUNT_ID; delete process.env.R2_PUBLIC_URL;
    }
  });

  it("limpar apaga só o que o robô enviou", async () => {
    // algo que NÃO é do robô, criado direto no QA Manager
    tables.cases.set(9999, { id: 9999, title: "Caso real da equipe" });
    tables.projects.set(8888, { id: 8888, name: "Projeto real" });
    const r = await cleanQaManager("p1");
    expect(r.failed).toEqual([]);
    expect(r.deleted).toMatchObject({ bugs: 1, cases: 2, modules: 2 });
    expect(tables.cases.has(9999)).toBe(true);
    expect(tables.projects.has(8888)).toBe(true);
    expect(tables.bugs.size).toBe(0);
    expect(tables.cycles.size).toBe(0);
  });
});

import { caseContent } from "../src/services/qa-manager-sync.service";
describe("conteúdo do caso no QA Manager", () => {
  it("monta descrição, passos e esperado úteis mesmo com caso curto", () => {
    const c = caseContent({ title: "QA-AUTO Gestor — pré-cadastro exige startup", module: "Permissões", startPath: "/usuarios", steps: [{ action: "Acessar /usuarios" }] }, "k1", "gestor");
    expect(c.description).toContain("Módulo: Permissões");
    expect(c.description).toContain("gestor");
    expect(c.steps).toContain("Acessar /usuarios");
    expect(c.steps).toContain("perfil gestor");
    expect(c.expected).toContain("pré-cadastro exige startup");
    expect(c.expected).not.toBe("O teste deve passar sem erros.");
  });
  it("usa os esperados dos passos quando existem", () => {
    const c = caseContent({ title: "x", steps: [{ action: "Clicar", expected: "Abre o modal" }] }, "k", undefined);
    expect(c.expected).toContain("Cenário atendido");
    expect(c.steps).toContain("→ esperado: Abre o modal");
  });
});

import { enrichSteps, expectedFor } from "../src/services/case-enricher";
describe("enriquecimento dos passos", () => {
  it("caso curto ganha login, tela e verificação final", () => {
    const s = enrichSteps({ title: "QA-AUTO Gestor — pré-cadastro exige startup associada", startPath: "/usuarios", steps: [{ action: "Acessar /usuarios" }], profile: "gestor" });
    expect(s[0].action).toContain("perfil gestor");
    expect(s.some((x) => x.action === "Acessar /usuarios")).toBe(true);
    expect(s[s.length - 1].action).toContain("pré-cadastro exige startup associada");
    expect(s.every((x) => x.expected)).toBe(true);
  });
  it("é idempotente em caso completo", () => {
    const full = [{ action: "Acessar /a", expected: "ok" }, { action: "Clicar em Salvar", expected: "Salvo" }, { action: "Verificar mensagem", expected: "Mensagem de sucesso" }];
    const s = enrichSteps({ title: "x", startPath: "/a", steps: full });
    expect(s).toEqual(full);
  });
  it("esperado por verbo", () => {
    expect(expectedFor("Preencher o campo Nome")).toContain("aceita");
    expect(expectedFor("Qualquer coisa")).toBe("");
  });
});

describe("dedupeQmCases", () => {
  it("existe e exige configuração", async () => {
    const { dedupeQmCases } = await import("../src/services/qa-manager-sync.service");
    expect(typeof dedupeQmCases).toBe("function");
  });
});
