import "express-async-errors";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import fs from "fs";
import os from "os";
import path from "path";

process.env.JWT_SECRET = "segredo-de-teste";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "netlog-"));
process.env.NETWORK_LOG_DIR = tmp;
jest.mock("../src/config/db", () => ({ prisma: {} }));

import { maskBody, captureEntry, finalizeLog, saveNetworkLog, loadNetworkLog, networkLogMode, failedEntry, NetEntry } from "../src/services/network-log";
import networkLogRouter from "../src/routes/network-log.routes";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.assinaturaqualquer";

describe("registro de rede: máscara", () => {
  it("mascara chaves sensíveis e JWT em JSON, em qualquer profundidade", () => {
    const { text } = maskBody(JSON.stringify({ usuario: { nome: "Ana", senha: "123", cpf: "11122233344", dados: [{ token: "abc", ok: 1 }] }, sessao: JWT }), "application/json");
    const o = JSON.parse(text);
    expect(o.usuario).toEqual({ nome: "Ana", senha: "***", cpf: "***", dados: [{ token: "***", ok: 1 }] });
    expect(o.sessao).toBe("***jwt***");
    expect(text).not.toContain("11122233344");
  });

  it("mascara formulário e JWT em texto solto; corta corpo grande", () => {
    expect(maskBody("usuario=ana&senha=123&x=1", "application/x-www-form-urlencoded").text).toBe("usuario=ana&senha=***&x=1");
    expect(maskBody(`Bearer ${JWT} fim`, "text/plain").text).toContain("***jwt***");
    const big = maskBody("a".repeat(50_000), "text/plain");
    expect(big.cut).toBe(true);
    expect(big.text.length).toBeLessThan(21_000);
    expect(maskBody("", "application/json")).toEqual({ text: "", cut: false });
  });
});

const fakeRes = (o: { type?: string; status?: number; ct?: string; body?: string; url?: string; post?: string }) => ({
  status: () => o.status ?? 200,
  url: () => o.url ?? "https://app.test/api/x?token=zzz&ok=1",
  request: () => ({ method: () => "POST", resourceType: () => o.type ?? "fetch", postData: () => o.post ?? null, timing: () => ({ responseEnd: 123.4 }) }),
  headers: () => ({ "content-type": `${o.ct ?? "application/json"}; charset=utf-8`, "content-length": "50" }),
  text: async () => o.body ?? "{}",
});

describe("registro de rede: captura e fechamento", () => {
  it("captura fetch com corpo, tempo e URL sem segredo; ignora corpo de arquivo", async () => {
    const e = await captureEntry(fakeRes({ body: '{"a":1}', post: "senha=1&n=2" }), 1, true);
    expect(e).toMatchObject({ n: 1, method: "POST", status: 200, type: "fetch", ms: 123, contentType: "application/json", body: '{"a":1}' });
    expect(e.url).toContain("token=***");
    expect(e.reqBody).toBe("senha=***&n=2");
    const img = await captureEntry(fakeRes({ type: "image", ct: "image/png" }), 2, true);
    expect(img.body).toBeUndefined();
    const semCota = await captureEntry(fakeRes({}), 3, false);
    expect(semCota.body).toBeUndefined();
  });

  it("corpo que nunca chega não trava a captura (limite de tempo)", async () => {
    jest.useFakeTimers();
    const res = { ...fakeRes({}), text: () => new Promise<string>(() => {}) };
    const p = captureEntry(res as any, 9, true);
    await jest.advanceTimersByTimeAsync(3100);
    const e = await p;
    jest.useRealTimers();
    expect(e.status).toBe(200);
    expect(e.body).toBeUndefined();
  });

  it("fecha o log: ordena, mascara o corpo, decodifica base64 e não guarda o corpo bruto", () => {
    const entries: NetEntry[] = [
      { n: 2, method: "GET", url: "https://a.test/b", status: 200, type: "fetch", contentType: "application/json", body: JSON.stringify({ passos: [{ nome: "Um", link: `/x/${b64({ plano: "basico" })}`, senha: "s" }] }) },
      { n: 1, method: "GET", url: "https://a.test/a", status: 200, type: "document" },
      failedEntry(3, "GET", "https://a.test/c?cpf=111", "fetch", "net::ERR_CONNECTION_RESET"),
    ];
    const out = finalizeLog(entries);
    expect(out.map((e) => e.n)).toEqual([1, 2, 3]);
    expect(out[1].decoded?.[0].fields).toEqual({ plano: "basico" });
    expect(out[1].body).toContain('"senha": "***"');
    expect(out[2]).toMatchObject({ status: 0, error: "net::ERR_CONNECTION_RESET" });
    expect(out[2].url).toContain("cpf=***");
  });

  it("limita a 150 chamadas", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ n: i, method: "GET", url: `https://a.test/${i}`, status: 200, type: "script" }));
    expect(finalizeLog(many)).toHaveLength(150);
  });
});

describe("registro de rede: gravação e rota com login", () => {
  const app = express();
  app.use("/network-logs", networkLogRouter);
  app.use((err: Error, _q: express.Request, res: express.Response, _n: express.NextFunction) => res.status(500).json({ error: err.message }));
  const auth = { Authorization: `Bearer ${jwt.sign({ sub: "u1", role: "ADMIN" }, "segredo-de-teste")}` };
  const id = "11111111-2222-3333-4444-555555555555";

  it("grava, lê e recusa identificador perigoso", () => {
    expect(saveNetworkLog(id, { savedAt: "2026-11-27T10:00:00Z", entries: [], console: ["[error] x"] })).toBe(true);
    expect(loadNetworkLog(id)?.console).toEqual(["[error] x"]);
    expect(saveNetworkLog("../fora", { savedAt: "", entries: [], console: [] })).toBe(false);
    expect(loadNetworkLog("../../etc/passwd")).toBeNull();
    expect(loadNetworkLog("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("modo: padrão só quando falha; all e off por variável", () => {
    delete process.env.NETWORK_LOG;
    expect(networkLogMode()).toBe("failed");
    process.env.NETWORK_LOG = "ALL";
    expect(networkLogMode()).toBe("all");
    process.env.NETWORK_LOG = "off";
    expect(networkLogMode()).toBe("off");
    process.env.NETWORK_LOG = "qualquer";
    expect(networkLogMode()).toBe("failed");
    delete process.env.NETWORK_LOG;
  });

  it("a rota exige login, devolve o log e responde 404 sem registro", async () => {
    expect((await request(app).get(`/network-logs/${id}`)).status).toBe(401);
    const ok = await request(app).get(`/network-logs/${id}`).set(auth);
    expect(ok.status).toBe(200);
    expect(ok.headers["cache-control"]).toBe("no-store");
    expect(ok.body.console).toEqual(["[error] x"]);
    expect((await request(app).get("/network-logs/00000000-0000-0000-0000-000000000000").set(auth)).status).toBe(404);
  });

  it("a pasta é oculta (começa com ponto) para o servidor de uploads negar", () => {
    const src = fs.readFileSync(path.join(__dirname, "../src/services/network-log.ts"), "utf8");
    expect(src).toContain('"uploads", ".network"');
    const idx = fs.readFileSync(path.join(__dirname, "../src/index.ts"), "utf8");
    expect(idx).toContain('dotfiles: "deny"');
  });
});
