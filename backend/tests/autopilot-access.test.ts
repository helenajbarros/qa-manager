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
import { canUseAutopilot, normalizeAutopilotUrl } from "../src/services/autopilotAccessService";

const tokenFor = (id: number, role: string) => jwt.sign({ id, role }, process.env.JWT_SECRET as string);

/** banco falso: usuário 1 = quem chama (papel e flag configuráveis), app_settings guarda a URL */
function fakeDb(me: { role: string; autopilot_access: any }, url = "http://localhost:5173") {
  mockQuery.mockImplementation(async (sql: string, params: any[]) => {
    if (/FROM users/i.test(sql)) return [{ id: Number(params?.[0] ?? 1), name: "X", email: "x@x.com", role: me.role, active: 1, autopilot_access: me.autopilot_access }];
    if (/FROM app_settings/i.test(sql)) return url ? [{ key: "autopilot_url", value: url }] : [];
    return [];
  });
}

beforeEach(() => { mockQuery.mockReset(); mockExecute.mockReset(); mockExecute.mockResolvedValue({}); });

describe("canUseAutopilot", () => {
  it("admin sempre pode", () => expect(canUseAutopilot({ role: "admin", autopilot_access: 0 })).toBe(true));
  it("os demais só com o acesso marcado", () => {
    for (const role of ["manager", "editor", "viewer"]) {
      expect(canUseAutopilot({ role, autopilot_access: 0 })).toBe(false);
      expect(canUseAutopilot({ role, autopilot_access: false })).toBe(false);
      expect(canUseAutopilot({ role })).toBe(false);
      expect(canUseAutopilot({ role, autopilot_access: 1 })).toBe(true);
      expect(canUseAutopilot({ role, autopilot_access: true })).toBe(true);
    }
  });
  it("sem usuário, nega", () => expect(canUseAutopilot(undefined)).toBe(false));
});

describe("normalizeAutopilotUrl", () => {
  it("aceita http e https e tira a barra final", () => {
    expect(normalizeAutopilotUrl("http://localhost:5173/")).toBe("http://localhost:5173");
    expect(normalizeAutopilotUrl(" https://autopilot.exemplo.com ")).toBe("https://autopilot.exemplo.com");
  });
  it("vazio limpa", () => expect(normalizeAutopilotUrl("  ")).toBe(""));
  it("recusa javascript:, data:, ftp: e lixo", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.com", "não é endereço", "//x.com"]) {
      expect(normalizeAutopilotUrl(bad)).toBeNull();
    }
  });
  it("recusa endereço enorme", () => expect(normalizeAutopilotUrl("https://x.com/" + "a".repeat(400))).toBeNull());
});

describe("rotas", () => {
  it("sem login: 401", async () => {
    expect((await request(app).get("/api/autopilot/config")).status).toBe(401);
  });
  it("colaborador sem acesso: 403", async () => {
    fakeDb({ role: "editor", autopilot_access: 0 });
    const r = await request(app).get("/api/autopilot/config").set("Authorization", `Bearer ${tokenFor(5, "editor")}`);
    expect(r.status).toBe(403);
  });
  it("colaborador com acesso liberado: 200 e recebe o endereço", async () => {
    fakeDb({ role: "editor", autopilot_access: 1 });
    const r = await request(app).get("/api/autopilot/config").set("Authorization", `Bearer ${tokenFor(5, "editor")}`);
    expect(r.status).toBe(200);
    expect(r.body.data.url).toBe("http://localhost:5173");
  });
  it("não confia no papel do token: confere no banco", async () => {
    fakeDb({ role: "viewer", autopilot_access: 0 });
    const r = await request(app).get("/api/autopilot/config").set("Authorization", `Bearer ${tokenFor(5, "admin")}`);
    expect(r.status).toBe(403);
  });
  it("só admin muda o endereço", async () => {
    fakeDb({ role: "manager", autopilot_access: 1 });
    const r = await request(app).put("/api/autopilot/config").set("Authorization", `Bearer ${tokenFor(2, "manager")}`).send({ url: "https://a.com" });
    expect(r.status).toBe(403);
  });
  it("admin muda o endereço, mas não aceita javascript:", async () => {
    fakeDb({ role: "admin", autopilot_access: 0 });
    const auth = { Authorization: `Bearer ${tokenFor(1, "admin")}` };
    const bad = await request(app).put("/api/autopilot/config").set(auth).send({ url: "javascript:alert(1)" });
    expect(bad.status).toBe(400);
    const ok = await request(app).put("/api/autopilot/config").set(auth).send({ url: "https://autopilot.exemplo.com/" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.url).toBe("https://autopilot.exemplo.com");
  });
  it("só admin liga o acesso de alguém", async () => {
    fakeDb({ role: "manager", autopilot_access: 0 });
    const r = await request(app).put("/api/users/7/autopilot-access").set("Authorization", `Bearer ${tokenFor(2, "manager")}`).send({ enabled: true });
    expect(r.status).toBe(403);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("admin liga e desliga", async () => {
    fakeDb({ role: "admin", autopilot_access: 0 });
    const auth = { Authorization: `Bearer ${tokenFor(1, "admin")}` };
    const on = await request(app).put("/api/users/7/autopilot-access").set(auth).send({ enabled: true });
    expect(on.status).toBe(200);
    expect(mockExecute).toHaveBeenCalledWith(expect.stringContaining("autopilot_access"), [1, 7]);
    mockExecute.mockClear();
    await request(app).put("/api/users/7/autopilot-access").set(auth).send({ enabled: false });
    expect(mockExecute).toHaveBeenCalledWith(expect.stringContaining("autopilot_access"), [0, 7]);
  });
});
