import crypto from "crypto";
const mockSend = jest.fn();
jest.mock("nodemailer", () => ({ __esModule: true, default: { createTransport: () => ({ sendMail: (...a: any[]) => mockSend(...a) }) } }));
jest.mock("bcrypt", () => ({ hash: jest.fn(async () => "HASHED"), compare: jest.fn() }));
process.env.JWT_SECRET = "segredo-de-teste";
process.env.QA_UPLOAD_DIR = require("os").tmpdir();

const mockQuery = jest.fn();
const mockExecute = jest.fn();
jest.mock("../src/database/connection", () => ({ query: (...a: any[]) => mockQuery(...a), execute: (...a: any[]) => mockExecute(...a), queryOne: jest.fn(), USE_PG: false, initDatabase: jest.fn() }));

import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../src/app";
import { mailEnabled, resetConfigured } from "../src/services/mailService";
import { emailCopy } from "../src/services/notificationsService";

const ENV = { ...process.env };
const configureMail = () => {
  process.env.SMTP_HOST = "smtp.exemplo.com";
  process.env.SMTP_FROM = "QA Manager <qa@exemplo.com>";
  process.env.APP_PUBLIC_URL = "https://site.exemplo.com/qa-manager/";
};
const tokenFor = (role: string) => jwt.sign({ id: 1, role }, process.env.JWT_SECRET as string);
const sha = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

beforeEach(() => {
  mockQuery.mockReset(); mockExecute.mockReset(); mockSend.mockReset(); mockSend.mockResolvedValue({});
  for (const k of ["SMTP_HOST", "SMTP_FROM", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "APP_PUBLIC_URL"]) delete (process.env as any)[k];
});
afterAll(() => { Object.assign(process.env, ENV); });

describe("configuração de e-mail", () => {
  it("sem variáveis, tudo desligado", () => {
    expect(mailEnabled()).toBe(false);
    expect(resetConfigured()).toBe(false);
  });
  it("recuperação de senha exige envio E endereço do site", () => {
    process.env.SMTP_HOST = "h"; process.env.SMTP_FROM = "f@x.com";
    expect(mailEnabled()).toBe(true);
    expect(resetConfigured()).toBe(false);
    process.env.APP_PUBLIC_URL = "https://a.com";
    expect(resetConfigured()).toBe(true);
  });
});

describe("esqueci minha senha", () => {
  it("sem e-mail configurado: 503 com explicação, sem tentar enviar", async () => {
    const r = await request(app).post("/api/users/forgot-password").send({ email: "a@b.com" });
    expect(r.status).toBe(503);
    expect(r.body.error).toMatch(/ainda não está ligada/);
    expect(mockSend).not.toHaveBeenCalled();
  });
  it("pede o e-mail", async () => {
    configureMail();
    expect((await request(app).post("/api/users/forgot-password").send({})).status).toBe(400);
  });
  it("e-mail que existe: manda o link; guarda só o HASH do código", async () => {
    configureMail();
    mockQuery.mockResolvedValueOnce([{ id: 7, name: "Helena", email: "helena@x.com", active: 1 }]);
    const r = await request(app).post("/api/users/forgot-password").send({ email: "Helena@X.com " });
    expect(r.status).toBe(200);
    expect(mockSend).toHaveBeenCalledTimes(1);
    const mail = mockSend.mock.calls[0][0];
    expect(mail.to).toBe("helena@x.com");
    const link = (mail.text.match(/https:\/\/site\.exemplo\.com\/qa-manager\/reset-password\?token=([0-9a-f]{64})/) || [])[1];
    expect(link).toBeTruthy();
    const insert = mockExecute.mock.calls.find((c) => /INSERT INTO password_resets/.test(c[0]));
    expect(insert[1][1]).toBe(sha(link));
    expect(insert[1][1]).not.toBe(link);
    // cancela pedidos anteriores
    expect(mockExecute.mock.calls.some((c) => /UPDATE password_resets SET used_at/.test(c[0]))).toBe(true);
  });
  it("e-mail que NÃO existe (ou conta inativa): mesma resposta, nenhum e-mail", async () => {
    configureMail();
    mockQuery.mockResolvedValueOnce([]);
    const a = await request(app).post("/api/users/forgot-password").send({ email: "nao@existe.com" });
    mockQuery.mockResolvedValueOnce([{ id: 8, name: "X", email: "x@x.com", active: 0 }]);
    const b = await request(app).post("/api/users/forgot-password").send({ email: "x@x.com" });
    expect(a.status).toBe(200); expect(b.status).toBe(200);
    expect(a.body.message).toBe(b.body.message);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe("redefinir a senha com o código", () => {
  const good = "a".repeat(64);
  const row = (over: any = {}) => ({ user_id: 7, token_hash: sha(good), expires_at: new Date(Date.now() + 600000).toISOString(), used_at: null, ...over });
  it("código desconhecido, usado ou vencido: 400", async () => {
    mockQuery.mockResolvedValueOnce([]);
    expect((await request(app).post("/api/users/reset-password").send({ token: good, password: "novasenha1" })).status).toBe(400);
    mockQuery.mockResolvedValueOnce([row({ used_at: new Date().toISOString() })]);
    expect((await request(app).post("/api/users/reset-password").send({ token: good, password: "novasenha1" })).status).toBe(400);
    mockQuery.mockResolvedValueOnce([row({ expires_at: new Date(Date.now() - 1000).toISOString() })]);
    expect((await request(app).post("/api/users/reset-password").send({ token: good, password: "novasenha1" })).status).toBe(400);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("senha curta: 400 e nada é alterado", async () => {
    mockQuery.mockResolvedValueOnce([row()]);
    const r = await request(app).post("/api/users/reset-password").send({ token: good, password: "curta" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/8 caracteres/);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("código bom: troca a senha (hash) e marca o código como usado", async () => {
    mockQuery.mockResolvedValueOnce([row()]);
    const r = await request(app).post("/api/users/reset-password").send({ token: good, password: "novasenha1" });
    expect(r.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual([sha(good)]);
    const upd = mockExecute.mock.calls.find((c) => /UPDATE users SET password/.test(c[0]));
    expect(upd[1]).toEqual(["HASHED", 7]);
    expect(mockExecute.mock.calls.some((c) => /UPDATE password_resets SET used_at/.test(c[0]))).toBe(true);
  });
});

describe("notificação por e-mail", () => {
  const user = (over: any = {}) => ({ name: "Helena", email: "helena@x.com", active: 1, notify_email: 1, ...over });
  it("desligado: não envia", async () => {
    expect(await emailCopy(1, "oi")).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it("quem desligou a opção não recebe", async () => {
    configureMail();
    mockQuery.mockResolvedValueOnce([user({ notify_email: 0 })]);
    expect(await emailCopy(1, "oi")).toBe(false);
    mockQuery.mockResolvedValueOnce([user({ notify_email: false })]);
    expect(await emailCopy(1, "oi")).toBe(false);
    expect(mockSend).not.toHaveBeenCalled();
  });
  it("conta inativa não recebe", async () => {
    configureMail();
    mockQuery.mockResolvedValueOnce([user({ active: 0 })]);
    expect(await emailCopy(1, "oi")).toBe(false);
  });
  it("manda com o link do sistema e escapa o texto", async () => {
    configureMail();
    mockQuery.mockResolvedValueOnce([user()]);
    const ok = await emailCopy(1, 'Você foi atribuído ao bug "<b>x</b>"', "/bugs/12", "assigned");
    expect(ok).toBe(true);
    const mail = mockSend.mock.calls[0][0];
    expect(mail.subject).toBe("QA Manager: Bug atribuído a você");
    expect(mail.text).toContain("https://site.exemplo.com/qa-manager/bugs/12");
    expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(mail.html).not.toContain("<b>x</b>");
  });
  it("falha do servidor de e-mail não quebra nada", async () => {
    configureMail();
    mockSend.mockRejectedValueOnce(new Error("SMTP caiu"));
    mockQuery.mockResolvedValueOnce([user()]);
    expect(await emailCopy(1, "oi")).toBe(false);
  });
});

describe("rotas de administração do e-mail", () => {
  it("só admin vê o status e testa", async () => {
    expect((await request(app).get("/api/users/mail-status").set("Authorization", `Bearer ${tokenFor("editor")}`)).status).toBe(403);
    expect((await request(app).post("/api/users/mail-test").set("Authorization", `Bearer ${tokenFor("manager")}`)).status).toBe(403);
    const r = await request(app).get("/api/users/mail-status").set("Authorization", `Bearer ${tokenFor("admin")}`);
    expect(r.status).toBe(200);
    expect(r.body.data.enabled).toBe(false);
  });
  it("preferência de notificação: só aceita true/false", async () => {
    expect((await request(app).put("/api/users/me/notifications").set("Authorization", `Bearer ${tokenFor("viewer")}`).send({ email: "sim" })).status).toBe(400);
    const r = await request(app).put("/api/users/me/notifications").set("Authorization", `Bearer ${tokenFor("viewer")}`).send({ email: false });
    expect(r.status).toBe(200);
    expect(mockExecute.mock.calls.pop()[1]).toEqual([0, 1]);
  });
});

describe("compatibilidade", () => {
  it("se a coluna notify_email não existir, o usuário ainda é encontrado (login não quebra)", async () => {
    const { findById } = await import("../src/services/usersService");
    mockQuery.mockRejectedValueOnce(new Error("no such column: notify_email"));
    mockQuery.mockResolvedValueOnce([{ id: 1, name: "H" }]);
    expect(await findById(1)).toEqual({ id: 1, name: "H", can_autopilot: false });
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});
