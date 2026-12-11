jest.mock("bcrypt", () => ({ hash: jest.fn(async () => "HASHED"), compare: jest.fn() }));
process.env.JWT_SECRET = "segredo-de-teste";
process.env.QA_UPLOAD_DIR = require("os").tmpdir();
jest.mock("../src/database/connection", () => ({ query: jest.fn(async () => []), execute: jest.fn(), queryOne: jest.fn(), USE_PG: false }));

import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../src/app";
import { searchTopics, cleanQuestion, ask, remaining, _resetUsage, dailyLimit } from "../src/services/helpChatService";
import { HELP_TOPICS } from "../src/services/helpKnowledge";

const auth = () => ({ Authorization: `Bearer ${jwt.sign({ id: 3, role: "editor" }, process.env.JWT_SECRET as string)}` });
const realFetch = (global as any).fetch;

beforeEach(() => {
  delete process.env.ANTHROPIC_API_KEY; delete process.env.HELP_AI_DAILY_LIMIT; delete process.env.HELP_AI_MODEL;
  _resetUsage();
});
afterAll(() => { (global as any).fetch = realFetch; });

const aiReply = (text: string) => ({ ok: true, status: 200, json: async () => ({ content: [{ type: "text", text }] }) });

describe("busca nos guias", () => {
  it("acha o guia certo ignorando acento e maiúscula", () => {
    expect(searchTopics("Como eu CRIO um bug?")[0].id).toBe("criar-bug");
    expect(searchTopics("esqueci minha senha")[0].id).toBe("esqueci-senha");
    expect(searchTopics("o email caiu no SPAM")[0].id).toBe("email-notificacoes");
    expect(searchTopics("como libero o autopilot para alguem")[0].id).toBe("autopilot-acesso");
    expect(searchTopics("sincronizar status do clickup")[0].id).toBe("clickup");
  });
  it("acha os guias de ciclo, execução, módulo, caso, projeto e dashboard", () => {
    expect(searchTopics("me diga como é que eu faço para criar um ciclo de teste")[0].id).toBe("criar-ciclo");
    expect(searchTopics("como registrar o resultado de um teste")[0].id).toBe("executar-teste");
    expect(searchTopics("como criar um módulo")[0].id).toBe("criar-modulo");
    expect(searchTopics("como criar um caso de teste")[0].id).toBe("criar-caso");
    expect(searchTopics("como criar um projeto")[0].id).toBe("criar-projeto");
    expect(searchTopics("o que mostra o dashboard")[0].id).toBe("dashboard");
  });
  it("criar ciclo não devolve os guias de bug", () => {
    const ids = searchTopics("como criar um ciclo de teste").map(t => t.id);
    expect(ids[0]).toBe("criar-ciclo");
    expect(ids).not.toContain("criar-bug");
  });
  it("não devolve nada para assunto que não existe", () => {
    expect(searchTopics("receita de bolo de cenoura")).toEqual([]);
  });
  it("todo guia tem id único, título e texto", () => {
    const ids = HELP_TOPICS.map(t => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of HELP_TOPICS) { expect(t.title.length).toBeGreaterThan(3); expect(t.body.length).toBeGreaterThan(40); }
  });
});

describe("validação da pergunta", () => {
  it("recusa vazio, só espaços, tipo errado e texto enorme", () => {
    for (const bad of ["", "   ", undefined, null, 5, {}, "a".repeat(501)]) expect(cleanQuestion(bad as any)).toBeNull();
  });
  it("aceita e normaliza espaços", () => expect(cleanQuestion("  como   criar um bug ")).toBe("como criar um bug"));
});

describe("modo básico (sem chave de IA)", () => {
  it("responde com o guia e cita a fonte", async () => {
    const r = await ask(1, "como criar um bug");
    expect(r.mode).toBe("basico");
    expect(r.sources).toContain("Como criar um bug");
    expect(r.answer).toContain("menu Bugs");
  });
  it("assunto desconhecido: diz que não encontrou, sem inventar", async () => {
    const r = await ask(1, "receita de bolo");
    expect(r.mode).toBe("basico");
    expect(r.sources).toEqual([]);
    expect(r.answer).toMatch(/Não encontrei/);
  });
});

describe("modo IA", () => {
  it("usa a chave, manda só a pergunta e o guia, e devolve o texto", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste";
    const f = jest.fn().mockResolvedValue(aiReply("1. Abra Bugs."));
    (global as any).fetch = f;
    const r = await ask(1, "como crio um bug?");
    expect(r.mode).toBe("ia");
    expect(r.answer).toBe("1. Abra Bugs.");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.headers["x-api-key"]).toBe("sk-ant-teste");
    const body = JSON.parse(init.body);
    expect(body.messages).toEqual([{ role: "user", content: "como crio um bug?" }]);
    expect(body.system).toContain("SOMENTE");
    expect(body.system).toContain("Como criar um bug");
    expect(JSON.stringify(body)).not.toContain("sk-ant-teste");
  });
  it("se a IA falhar, cai no modo básico em vez de dar erro", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste";
    (global as any).fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    const r = await ask(1, "esqueci minha senha");
    expect(r.mode).toBe("basico");
    expect(r.answer).toContain("Esqueci minha senha");
  });
  it("se a rede falhar, também cai no básico", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste";
    (global as any).fetch = jest.fn().mockRejectedValue(new Error("rede"));
    expect((await ask(1, "como criar um bug")).mode).toBe("basico");
  });
  it("respeita o limite diário por pessoa e passa para o básico", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste";
    process.env.HELP_AI_DAILY_LIMIT = "2";
    const f = jest.fn().mockResolvedValue(aiReply("ok"));
    (global as any).fetch = f;
    expect((await ask(7, "como criar um bug")).mode).toBe("ia");
    expect((await ask(7, "como criar um bug")).mode).toBe("ia");
    expect(remaining(7)).toBe(0);
    expect((await ask(7, "como criar um bug")).mode).toBe("basico");
    expect(f).toHaveBeenCalledTimes(2);
    // outra pessoa não é afetada
    expect((await ask(8, "como criar um bug")).mode).toBe("ia");
  });
  it("limite padrão é 30", () => expect(dailyLimit()).toBe(30));
});

describe("rotas", () => {
  it("exigem login", async () => {
    expect((await request(app).post("/api/help/ask").send({ question: "oi tudo" })).status).toBe(401);
    expect((await request(app).get("/api/help/status")).status).toBe(401);
  });
  it("pergunta inválida: 400", async () => {
    const r = await request(app).post("/api/help/ask").set(auth()).send({ question: "" });
    expect(r.status).toBe(400);
  });
  it("responde no modo básico e informa o estado", async () => {
    const r = await request(app).post("/api/help/ask").set(auth()).send({ question: "como criar um bug" });
    expect(r.status).toBe(200);
    expect(r.body.data.mode).toBe("basico");
    const s = await request(app).get("/api/help/status").set(auth());
    expect(s.body.data).toEqual({ ai: false, limit: 30, remaining: 30 });
  });
});
