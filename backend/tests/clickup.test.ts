import crypto from "crypto";
jest.mock("bcrypt", () => ({ hash: jest.fn(), compare: jest.fn() }));
process.env.JWT_SECRET = "segredo-de-teste";
process.env.QA_UPLOAD_DIR = require("os").tmpdir();

const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock("../src/database/connection", () => ({ query: (...a: any[]) => mockQuery(...a), execute: (...a: any[]) => mockExecute(...a), queryOne: jest.fn(), USE_PG: false, initDatabase: jest.fn() }));

import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../src/app";
import { mapStatus, buildTask, taskIdOf, enc, dec, isClickupUrl, pickClickupStatus } from "../src/services/clickupService";

const tokenFor = (role: string) => jwt.sign({ id: 1, role }, process.env.JWT_SECRET as string);

describe("ClickUp (QA Manager)", () => {
  beforeEach(() => { mockQuery.mockReset(); mockExecute.mockReset(); });

  it("escolhe na lista do ClickUp o status equivalente ao do bug", () => {
    const l = [{ status: "to do", type: "open" }, { status: "em andamento", type: "custom" }, { status: "em revisão", type: "custom" }, { status: "concluído", type: "done" }, { status: "fechado", type: "closed" }];
    expect(pickClickupStatus("open", l)).toBe("to do");
    expect(pickClickupStatus("in_progress", l)).toBe("em andamento");
    expect(pickClickupStatus("in_review", l)).toBe("em revisão");
    expect(pickClickupStatus("fixed", l)).toBe("concluído");
    expect(pickClickupStatus("closed", l)).toBe("fechado");
    expect(pickClickupStatus("fixed", [{ status: "to do", type: "open" }])).toBeNull();
  });
  it("bug marcado A CONFIRMAR vai com a tag a-confirmar", () => {
    expect(buildTask({ id: 1, title: "QA-AUTO [API] M — [A CONFIRMAR] x", severity: "high" }).tags).toContain("a-confirmar");
    expect(buildTask({ id: 1, title: "QA-AUTO [API] M — x", severity: "high" }).tags).not.toContain("a-confirmar");
  });
  it("mapeia status do ClickUp para o do bug", () => {
    expect(mapStatus({ status: "open", type: "open" })).toBe("open");
    expect(mapStatus({ status: "em andamento", type: "custom" })).toBe("in_progress");
    expect(mapStatus({ status: "in review", type: "custom" })).toBe("in_review");
    expect(mapStatus({ status: "em revisão", type: "custom" })).toBe("in_review");
    expect(mapStatus({ status: "complete", type: "done" })).toBe("fixed");
    expect(mapStatus({ status: "closed", type: "closed" })).toBe("closed");
    expect(mapStatus({ status: "coisa estranha", type: "custom" })).toBeNull();
  });
  it("extrai o id da task e reconhece link do ClickUp", () => {
    expect(taskIdOf("https://app.clickup.com/t/86abc123")).toBe("86abc123");
    expect(taskIdOf("https://app.clickup.com/t/9012/ABC-12")).toBe("ABC-12");
    expect(isClickupUrl("https://jira.x/browse/1")).toBe(false);
  });
  it("cifra e decifra o token", () => {
    const e = enc("pk_123456789012");
    expect(e).not.toContain("pk_");
    expect(dec(e)).toBe("pk_123456789012");
  });
  it("monta a task com impacto, passos e prioridade", () => {
    const t = buildTask({ id: 7, title: "Erro ao salvar", severity: "high", priority: "critical", impact: "Não cadastra clientes", steps: "1. abrir", module_name: "Cadastro", created_by_name: "Ana" });
    expect(t.priority).toBe(1);
    expect(t.markdown_description).toContain("## Impacto no negócio");
    expect(t.markdown_description).toContain("Bug #7");
    expect(t.tags).toEqual(expect.arrayContaining(["qa-manager", "bug", "high", "cadastro"]));
  });

  it("webhook sem assinatura válida é recusado", async () => {
    mockQuery.mockResolvedValue([{ value: JSON.stringify({ webhookSecretEnc: enc("segredo") }) }]);
    const res = await request(app).post("/api/integrations/clickup/webhook").set("Content-Type", "application/json").send({ event: "taskStatusUpdated", task_id: "x" });
    expect(res.status).toBe(401);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("webhook: status movido registra QUEM moveu (usuário do QA Manager pelo e-mail)", async () => {
    const body = JSON.stringify({ event: "taskStatusUpdated", task_id: "abc", history_items: [{ field: "status", user: { username: "João Dev", email: "joao@x.com" }, after: { status: "em andamento", type: "custom" } }] });
    const sig = crypto.createHmac("sha256", "segredo").update(body).digest("hex");
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("app_settings")) return [{ value: JSON.stringify({ webhookSecretEnc: enc("segredo") }) }];
      if (sql.includes("FROM bugs WHERE tracker_url")) return [{ id: 5, status: "open" }];
      if (sql.includes("FROM users WHERE LOWER(email)")) return [{ id: 9, name: "João da Silva" }];
      return [];
    });
    const res = await request(app).post("/api/integrations/clickup/webhook").set("Content-Type", "application/json").set("x-signature", sig).send(body);
    expect(res.status).toBe(200);
    const acts = mockQuery.mock.calls.filter((c) => String(c[0]).includes("INSERT INTO bug_activity")).map((c) => c[1]);
    expect(acts).toContainEqual([5, 9, "alterou o status", "open → in_progress"]);
    expect(acts).toContainEqual([5, null, "movido no ClickUp por João Dev", "status no ClickUp: em andamento"]);
  });
  it("webhook: responsável atribuído no ClickUp vira o responsável do bug", async () => {
    const body = JSON.stringify({ event: "taskAssigneeUpdated", task_id: "abc", history_items: [{ field: "assignee_add", user: { username: "Maria QA", email: "maria@x.com" }, after: { username: "João Dev", email: "joao@x.com" } }] });
    const sig = crypto.createHmac("sha256", "segredo").update(body).digest("hex");
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("app_settings")) return [{ value: JSON.stringify({ webhookSecretEnc: enc("segredo") }) }];
      if (sql.includes("FROM bugs WHERE tracker_url")) return [{ id: 5, title: "Bug", assigned_to_id: null }];
      if (sql.includes("FROM users WHERE LOWER(email)")) return [{ id: 9, name: "João da Silva" }];
      return [];
    });
    const res = await request(app).post("/api/integrations/clickup/webhook").set("Content-Type", "application/json").set("x-signature", sig).send(body);
    expect(res.status).toBe(200);
    expect(mockExecute).toHaveBeenCalledWith("UPDATE bugs SET assigned_to_id=$1, clickup_assignee=NULL WHERE id=$2", [9, 5]);
  });
  it("bug que está no ClickUp: editar aqui não troca o responsável (fica o do ClickUp)", async () => {
    const { update } = require("../src/services/bugsService");
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM bugs b")) return [{ id: 5, status: "open", title: "t", tracker_url: "https://app.clickup.com/t/abc", assigned_to_id: 3 }];
      return [];
    });
    await update(5, { title: "t", status: "open", assigned_to_id: 7, tracker_url: "https://app.clickup.com/t/abc" }, 1);
    const call = mockExecute.mock.calls.find((c) => String(c[0]).startsWith("UPDATE bugs SET title"));
    expect(call![1][9]).toBe(3);
    mockExecute.mockClear();
    mockQuery.mockImplementation(async (sql: string) => (sql.includes("FROM bugs b") ? [{ id: 6, status: "open", title: "t", tracker_url: null, assigned_to_id: 3 }] : []));
    await update(6, { title: "t", status: "open", assigned_to_id: 7 }, 1);
    expect(mockExecute.mock.calls.find((c) => String(c[0]).startsWith("UPDATE bugs SET title"))![1][9]).toBe(7);
  });
  it("responsável do ClickUp sem usuário no QA Manager: o nome aparece mesmo assim", async () => {
    const { mirrorAssignee } = require("../src/services/clickupService");
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM bugs WHERE tracker_url")) return [{ id: 5, title: "Bug", assigned_to_id: null, clickup_assignee: null }];
      return []; // nenhum usuário com esse e-mail/nome
    });
    const r = await mirrorAssignee("abc", { add: { username: "Pedro Dev", email: "pedro@x.com" } }, { username: "Maria QA" });
    expect(r).toEqual({ id: 5, to: "Pedro Dev" });
    expect(mockExecute).toHaveBeenCalledWith("UPDATE bugs SET assigned_to_id=NULL, clickup_assignee=$1 WHERE id=$2", ["Pedro Dev", 5]);
  });
  it("webhook com assinatura certa atualiza o status do bug", async () => {
    const body = JSON.stringify({ event: "taskStatusUpdated", task_id: "abc", history_items: [{ field: "status", after: { status: "em andamento", type: "custom" } }] });
    const sig = crypto.createHmac("sha256", "segredo").update(body).digest("hex");
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("app_settings")) return [{ value: JSON.stringify({ webhookSecretEnc: enc("segredo") }) }];
      if (sql.includes("FROM bugs WHERE tracker_url")) return [{ id: 5, status: "open" }];
      return [];
    });
    const res = await request(app).post("/api/integrations/clickup/webhook").set("Content-Type", "application/json").set("x-signature", sig).send(body);
    expect(res.status).toBe(200);
    expect(mockExecute).toHaveBeenCalledWith("UPDATE bugs SET status=$1 WHERE id=$2", ["in_progress", 5]);
  });

  it("admin liga o envio automático e o status devolve a flag", async () => {
    let saved = "{}";
    mockQuery.mockImplementation(async (sql: string) => (sql.includes("app_settings") ? [{ key: "clickup", value: saved }] : []));
    mockExecute.mockImplementation(async (_sql: string, params: any[]) => { if (String(_sql).includes("UPDATE app_settings")) saved = params[0]; return { changes: 1 }; });
    const put = await request(app).put("/api/integrations/clickup/config").set("Authorization", `Bearer ${tokenFor("admin")}`).send({ auto_send: true });
    expect(put.status).toBe(200);
    expect(put.body.data.autoSend).toBe(true);
    expect((await request(app).put("/api/integrations/clickup/config").set("Authorization", `Bearer ${tokenFor("editor")}`).send({ auto_send: false })).status).toBe(403);
  });

  it("token pessoal: viewer não grava; token inválido é recusado", async () => {
    expect((await request(app).put("/api/integrations/clickup/my-token").set("Authorization", `Bearer ${tokenFor("viewer")}`).send({ token: "pk_123456789012" })).status).toBe(403);
    const bad = await request(app).put("/api/integrations/clickup/my-token").set("Authorization", `Bearer ${tokenFor("editor")}`).send({ token: "abc" });
    expect(bad.status).toBe(400);
  });
  it("configurar o token exige admin; enviar exige editor (viewer não)", async () => {
    expect((await request(app).put("/api/integrations/clickup/config").set("Authorization", `Bearer ${tokenFor("editor")}`).send({ token: "pk_123456789012" })).status).toBe(403);
    expect((await request(app).post("/api/integrations/clickup/send").set("Authorization", `Bearer ${tokenFor("viewer")}`).send({ bug_ids: [1] })).status).toBe(403);
    expect((await request(app).get("/api/integrations/clickup/status")).status).toBe(401);
  });
});

describe("importar task do ClickUp como bug", () => {
  beforeEach(() => { mockQuery.mockReset(); mockExecute.mockReset(); });
  it("task criada direto no ClickUp vira bug; as que saíram do QA Manager ou já existem são puladas", async () => {
    const { importTask } = require("../src/services/clickupService");
    let inserted: any[] = [];
    mockQuery.mockImplementation(async (sql: string, p: any[]) => {
      if (sql.includes("FROM bugs WHERE tracker_url")) return [];
      if (sql.includes("INSERT INTO bugs")) { inserted = p; return [{ id: 77 }]; }
      if (sql.includes("FROM bugs b") || sql.includes("FROM bugs WHERE id")) return [{ id: 77, title: "x" }];
      return []; // nenhum usuário correspondente
    });
    const task = { id: "abc", name: "Erro ao salvar edital", url: "https://app.clickup.com/t/abc", priority: { id: "2" }, status: { status: "to do", type: "open" }, assignees: [{ id: 1, username: "Pedro Dev", email: "pedro@x.com" }], creator: { username: "Maria PO", email: "maria@x.com" }, tags: [], text_content: "Ao salvar dá erro" };
    const r = await importTask(task, 3);
    expect(r).toEqual({ id: 77, title: "Erro ao salvar edital" });
    expect(inserted[0]).toBe("Erro ao salvar edital");
    expect(inserted[3]).toBe("https://app.clickup.com/t/abc");
    expect(inserted[4]).toBe("high"); // prioridade 2 = alta
    expect(mockExecute).toHaveBeenCalledWith("UPDATE bugs SET clickup_assignee=$1 WHERE id=$2", ["Pedro Dev", 77]);
    // enviada pelo próprio QA Manager (tag qa-manager): não importa de volta
    expect(await importTask({ ...task, tags: [{ name: "qa-manager" }] }, 3)).toBeNull();
    // já é bug
    mockQuery.mockImplementation(async (sql: string) => (sql.includes("FROM bugs WHERE tracker_url") ? [{ id: 1 }] : []));
    expect(await importTask(task, 3)).toBeNull();
  });
});
