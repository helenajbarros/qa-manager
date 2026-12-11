jest.mock("bcrypt", () => ({ hash: jest.fn(async () => "HASHED"), compare: jest.fn() }));
process.env.JWT_SECRET = "segredo-de-teste";
process.env.QA_UPLOAD_DIR = require("os").tmpdir();

const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock("../src/database/connection", () => ({
  query: (...a: any[]) => mockQuery(...a), execute: (...a: any[]) => mockExecute(...a), queryOne: jest.fn(), USE_PG: false,
}));

import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../src/app";
import { scrubSecrets, validateKnowledge, buildContext, ProjectContext } from "../src/services/projectKnowledgeService";
import { answerLocal, contextForAi, looksLikeProjectQuestion } from "../src/services/projectChatService";
import { _resetUsage } from "../src/services/helpChatService";

const tok = (id: number, role: string) => ({ Authorization: `Bearer ${jwt.sign({ id, role }, process.env.JWT_SECRET as string)}` });
const realFetch = (global as any).fetch;

let switchOn = false;
let knowledge: any[] = [];
function fakeDb(opts: { access?: boolean } = {}) {
  const access = opts.access !== false;
  mockQuery.mockImplementation(async (sql: string, params: any[] = []) => {
    if (/FROM user_projects/i.test(sql)) return access ? [{ project_id: 1 }] : [];
    if (/FROM projects p/i.test(sql)) return access ? [{ id: 1, name: "PTHI" }] : [];
    if (/SELECT name, description FROM projects/i.test(sql)) return [{ name: "PTHI", description: "Sistema de editais" }];
    if (/FROM modules WHERE project_id/i.test(sql)) return [{ id: 1, name: "Editais" }, { id: 2, name: "Usuários" }];
    if (/FROM test_cases tc JOIN modules/i.test(sql)) return [
      { module_id: 1, title: "Inscrever candidato no edital" }, { module_id: 1, title: "Cancelar inscrição" }, { module_id: 2, title: "Cadastrar usuário" }];
    if (/FROM bugs WHERE project_id/i.test(sql)) return [{ status: "open", n: "3" }, { status: "fixed", n: 2 }];
    if (/FROM project_environments/i.test(sql)) return [{ name: "Homologação" }];
    if (/FROM test_cycles WHERE project_id/i.test(sql)) return [{ id: 9, name: "Sprint 12", status: "active" }, { id: 8, name: "Sprint 11", status: "closed" }];
    if (/FROM test_executions WHERE cycle_id/i.test(sql)) return params[0] === 9
      ? [{ status: "passed", n: 30 }, { status: "failed", n: 8 }, { status: "blocked", n: 2 }, { status: "not_executed", n: 10 }]
      : [{ status: "passed", n: 5 }, { status: "failed", n: 5 }];
    if (/FROM project_knowledge WHERE project_id=\$1 AND source/i.test(sql)) return [];
    if (/FROM project_knowledge/i.test(sql)) return knowledge;
    if (/FROM app_settings/i.test(sql)) return [{ key: "help_ai_project_data", value: switchOn ? "1" : "0" }];
    return [];
  });
}

beforeEach(() => {
  mockQuery.mockReset(); mockExecute.mockReset(); mockExecute.mockResolvedValue({});
  delete process.env.ANTHROPIC_API_KEY; _resetUsage(); switchOn = false;
  knowledge = [{ source: "autopilot", title: "Entendimento do PTHI", content: "O robô aprendeu que o botão Salvar fica no rodapé do formulário de edital.", updated_at: "2026-12-11" }];
  fakeDb();
});
afterAll(() => { (global as any).fetch = realFetch; });

describe("scrubSecrets e validação do conhecimento", () => {
  it("mascara token, chave, JWT, bearer, senha e CPF", () => {
    const t = scrubSecrets("token pk_abcdefghijk123 chave sk-ant-abcdefghijk senha: 12345 Bearer abcdefghijklmnop cpf 123.456.789-09 jwt eyJhbGciOi.eyJzdWIiOiIx.abcdefghijk");
    expect(t).not.toMatch(/pk_abc|sk-ant|12345|abcdefghijklmnop|123\.456|eyJhbGci/);
    expect(t).toContain("[removido]");
  });
  it("valida origem, título e tamanho", () => {
    expect(typeof validateKnowledge({ source: "x", title: "t", content: "c" })).toBe("string");
    expect(typeof validateKnowledge({ source: "manual", title: "", content: "c" })).toBe("string");
    expect(typeof validateKnowledge({ source: "manual", title: "t", content: "" })).toBe("string");
    expect(typeof validateKnowledge({ source: "manual", title: "t", content: "a".repeat(20001) })).toBe("string");
    const ok: any = validateKnowledge({ source: "autopilot", title: "  Mapa  ", content: "senha: abc123 e o botão" });
    expect(ok.title).toBe("Mapa");
    expect(ok.content).not.toContain("abc123");
  });
});

describe("contexto do projeto", () => {
  it("traz módulos, casos, contagens e conhecimento, e nunca consulta título de bug", async () => {
    const ctx = await buildContext(1);
    expect(ctx.modules.map(m => m.name)).toEqual(["Editais", "Usuários"]);
    expect(ctx.modules[0].cases).toContain("Cancelar inscrição");
    expect(ctx.bugCounts).toEqual({ open: 3, fixed: 2 });
    expect(ctx.knowledge[0].title).toBe("Entendimento do PTHI");
    const sqls = mockQuery.mock.calls.map(c => String(c[0]));
    expect(sqls.some(s => /FROM bugs/i.test(s) && /title|description|comment/i.test(s.split("FROM bugs")[0]))).toBe(false);
  });
});

describe("respostas locais (sem IA)", () => {
  let ctx: ProjectContext;
  beforeEach(async () => { ctx = await buildContext(1); });
  it("reconhece pergunta sobre o projeto", () => {
    expect(looksLikeProjectQuestion("o que o módulo Editais cobre?", ctx)).toBe(true);
    expect(looksLikeProjectQuestion("o que o robô aprendeu?", ctx)).toBe(true);
    expect(looksLikeProjectQuestion("como crio um bug", ctx)).toBe(false);
  });
  it("lista os casos de um módulo", () => {
    const r = answerLocal(ctx, "o que o módulo Editais cobre?");
    expect(r.answer).toContain("Inscrever candidato no edital");
    expect(r.sources).toContain("Módulo Editais");
  });
  it("lista os módulos", () => expect(answerLocal(ctx, "quais módulos tem o projeto?").answer).toContain("Usuários (1 caso(s))"));
  it("bugs: só contagem, e avisa que não lê títulos", () => {
    const a = answerLocal(ctx, "quantos bugs tem?").answer;
    expect(a).toContain("5 no total");
    expect(a).toContain("3 abertos");
    expect(a).toMatch(/não lê o título/);
  });
  it("o que o robô aprendeu", () => expect(answerLocal(ctx, "o que o robô aprendeu sobre o botão salvar?").answer).toContain("rodapé"));
  it("sem conhecimento guardado, explica", async () => {
    knowledge = [];
    const c2 = await buildContext(1);
    expect(answerLocal(c2, "o que o robô aprendeu?").answer).toMatch(/Ainda não há conhecimento/);
  });
  it("não inventa quando não acha", () => {
    const r = answerLocal(ctx, "qual a cor do logo do projeto?");
    expect(r.answer).toMatch(/Não encontrei/);
    expect(r.found).toBe(false);
  });
  it("'que projeto é' devolve o resumo do projeto", () => {
    const r = answerLocal(ctx, "me diga que projeto é pthi");
    expect(r.found).toBe(true);
    expect(r.answer).toContain(`Projeto ${ctx.name}`);
    expect(r.answer).toMatch(/módulo\(s\)/);
    expect(r.answer).toContain("Editais");
  });
  it("porcentagem de erros do último ciclo", () => {
    const r = answerLocal(ctx, "no ultimo ciclo do pthi qual a porcentagem de erros");
    expect(r.found).toBe(true);
    expect(r.answer).toContain("Sprint 12");
    expect(r.answer).toContain("50 execução(ões)");
    expect(r.answer).toContain("8 falharam (16%)");
    expect(r.answer).toContain("Taxa de erro (falhou): 16% do total e 20% do que já foi executado (40)");
    expect(r.answer).not.toContain("Sprint 11");
    expect(r.answer).not.toMatch(/Casos de teste relacionados/);
  });
  it("ciclo citado pelo nome e lista de ciclos", () => {
    expect(answerLocal(ctx, "taxa de falha do ciclo Sprint 11").answer).toContain("5 falharam (50%)");
    const all = answerLocal(ctx, "mostre os ultimos ciclos").answer;
    expect(all).toContain("Sprint 12"); expect(all).toContain("Sprint 11");
  });
  it("ciclo sem execuções ou projeto sem ciclos", () => {
    expect(answerLocal({ ...ctx, cycles: [] }, "qual o ultimo ciclo").answer).toMatch(/ainda não tem ciclos/);
    expect(answerLocal({ ...ctx, cycles: [{ name: "Vazio", status: "active", counts: {} }] }, "ultimo ciclo").answer).toMatch(/ainda não tem execuções/);
  });
  it("o contexto da IA inclui os ciclos só com contagens", () => {
    const c = contextForAi(ctx);
    expect(c).toContain("Sprint 12"); expect(c).toContain("8 failed");
  });
  it("rodada e mapa de telas do robô vêm do conhecimento guardado", async () => {
    knowledge = [
      { source: "autopilot", title: "Última rodada do robô — PTHI", content: "ÚLTIMA RODADA do robô (10/12/2026): 40 teste(s), 34 passaram (85%), 6 falharam (15%).", updated_at: "2026-12-11" },
      { source: "autopilot", title: "Mapa de telas do robô — PTHI", content: "MAPA DO SISTEMA: 12 tela(s).\n- /editais — Editais", updated_at: "2026-12-11" },
    ];
    const c2 = await buildContext(1);
    expect(answerLocal(c2, "como foi a ultima rodada do robo no pthi").answer).toContain("34 passaram (85%)");
    expect(answerLocal(c2, "quais telas o robo mapeou").answer).toContain("/editais");
    expect(looksLikeProjectQuestion("como foi a ultima rodada do robo", c2)).toBe(true);
  });
  it("'sobre o projeto' também devolve o resumo", () => {
    expect(answerLocal(ctx, "fale sobre o projeto").answer).toContain(`Projeto ${ctx.name}`);
  });
  it("'que projeto é' é reconhecido como pergunta de projeto, mas 'como criar um projeto' não", () => {
    expect(looksLikeProjectQuestion("me diga que projeto é pthi", ctx)).toBe(true);
    expect(looksLikeProjectQuestion("como criar um projeto", ctx)).toBe(false);
  });
  it("o contexto da IA não tem título de bug e limita o conhecimento", () => {
    const big: ProjectContext = { ...ctx, knowledge: [{ source: "autopilot", title: "G", content: "x".repeat(50000) }] };
    const t = contextForAi(big);
    expect(t).toContain("Editais (2 casos)");
    expect(t).toContain("BUGS (apenas contagem)");
    expect(t.length).toBeLessThan(20000);
  });
});

describe("rotas do chat com projeto", () => {
  it("sem acesso ao projeto: 403", async () => {
    fakeDb({ access: false });
    const r = await request(app).post("/api/help/ask").set(tok(5, "editor")).send({ question: "o que o módulo Editais cobre?", project_id: 1 });
    expect(r.status).toBe(403);
  });
  it("com acesso responde localmente, sem IA", async () => {
    const f = jest.fn(); (global as any).fetch = f;
    const r = await request(app).post("/api/help/ask").set(tok(5, "editor")).send({ question: "o que o módulo Editais cobre?", project_id: 1 });
    expect(r.status).toBe(200);
    expect(r.body.data.mode).toBe("basico");
    expect(r.body.data.answer).toContain("Inscrever candidato");
    expect(f).not.toHaveBeenCalled();
  });
  it("IA ligada mas interruptor DESLIGADO: nada do projeto vai para a IA", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste";
    const f = jest.fn(); (global as any).fetch = f;
    const r = await request(app).post("/api/help/ask").set(tok(5, "editor")).send({ question: "o que o módulo Editais cobre?", project_id: 1 });
    expect(r.body.data.mode).toBe("basico");
    expect(f).not.toHaveBeenCalled();
  });
  it("IA ligada e interruptor LIGADO: vai só a estrutura", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste"; switchOn = true;
    const f = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: "Cobre inscrição." }] }) });
    (global as any).fetch = f;
    const r = await request(app).post("/api/help/ask").set(tok(5, "editor")).send({ question: "o que o módulo Editais cobre?", project_id: 1 });
    expect(r.body.data.mode).toBe("ia");
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.system).toContain("Editais (2 casos)");
    expect(body.system).toContain("rodapé");
    expect(body.system).not.toContain("sk-ant-teste");
    expect(body.messages).toEqual([{ role: "user", content: "o que o módulo Editais cobre?" }]);
  });
  it("dúvida de uso, mesmo com projeto, não manda dados do projeto", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-teste"; switchOn = true;
    const f = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: "Abra Bugs." }] }) });
    (global as any).fetch = f;
    await request(app).post("/api/help/ask").set(tok(5, "editor")).send({ question: "como crio um bug", project_id: 1 });
    expect(JSON.parse(f.mock.calls[0][1].body).system).not.toContain("Editais (2 casos)");
  });
});

describe("interruptor e conhecimento", () => {
  it("só admin vê e muda o interruptor", async () => {
    expect((await request(app).get("/api/help/settings").set(tok(5, "manager"))).status).toBe(403);
    expect((await request(app).put("/api/help/settings").set(tok(5, "editor")).send({ project_data_to_ai: true })).status).toBe(403);
    const ok = await request(app).put("/api/help/settings").set(tok(1, "admin")).send({ project_data_to_ai: true });
    expect(ok.status).toBe(200);
    expect(mockExecute).toHaveBeenCalledWith(expect.stringContaining("app_settings"), ["1", "help_ai_project_data"]);
  });
  it("padrão do interruptor é desligado", async () => {
    const r = await request(app).get("/api/help/settings").set(tok(1, "admin"));
    expect(r.body.data.project_data_to_ai).toBe(false);
  });
  it("colaborador não envia conhecimento", async () => {
    const r = await request(app).put("/api/help/projects/1/knowledge").set(tok(5, "editor")).send({ source: "autopilot", title: "t", content: "c" });
    expect(r.status).toBe(403);
  });
  it("gerente com acesso envia, e segredo é mascarado antes de gravar", async () => {
    const r = await request(app).put("/api/help/projects/1/knowledge").set(tok(2, "manager"))
      .send({ source: "autopilot", title: "Mapa", content: "login com senha: abc123 no botão Entrar" });
    expect(r.status).toBe(200);
    const insert = mockExecute.mock.calls.find(c => /INSERT INTO project_knowledge/.test(c[0]));
    expect(insert![1][3]).not.toContain("abc123");
    expect(insert![1][3]).toContain("[removido]");
  });
  it("gerente sem acesso ao projeto: 403", async () => {
    fakeDb({ access: false });
    const r = await request(app).put("/api/help/projects/1/knowledge").set(tok(2, "manager")).send({ source: "manual", title: "t", content: "c" });
    expect(r.status).toBe(403);
  });
  it("conteúdo inválido: 400", async () => {
    const r = await request(app).put("/api/help/projects/1/knowledge").set(tok(2, "manager")).send({ source: "outro", title: "t", content: "c" });
    expect(r.status).toBe(400);
  });
});
