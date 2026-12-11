import { r2Enabled, isR2Url, publishFile, deleteByUrl, keepDaysAfterClose } from "../src/services/evidence-storage";

const ENV = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL", "EVIDENCE_KEEP_DAYS_AFTER_CLOSE"];
afterEach(() => ENV.forEach((k) => delete process.env[k]));

describe("evidências por link (R2)", () => {
  it("sem configuração nada muda: o caminho local continua", async () => {
    expect(r2Enabled()).toBe(false);
    expect(await publishFile("/uploads/executions/a.png", "p1")).toBe("/uploads/executions/a.png");
    expect(await publishFile(undefined, "p1")).toBeUndefined();
    expect(await deleteByUrl("https://x.com/evidence/a.png")).toBe(false);
  });
  it("exige endereço público https e só reconhece os próprios links", () => {
    Object.assign(process.env, { R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "b", R2_PUBLIC_URL: "http://pub.example.com" });
    expect(r2Enabled()).toBe(false);
    process.env.R2_PUBLIC_URL = "https://pub.example.com/";
    expect(r2Enabled()).toBe(true);
    expect(isR2Url("https://pub.example.com/evidence/p1/x.webp")).toBe(true);
    expect(isR2Url("https://outro.com/evidence/p1/x.webp")).toBe(false);
  });
  it("falha de rede no R2 não derruba o bug: devolve o caminho local", async () => {
    Object.assign(process.env, { R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "b", R2_PUBLIC_URL: "https://pub.example.com" });
    expect(await publishFile("/uploads/executions/nao-existe.png", "p1")).toBe("/uploads/executions/nao-existe.png");
  });
  it("prazo padrão é 5 dias e pode ser mudado", () => {
    expect(keepDaysAfterClose()).toBe(5);
    process.env.EVIDENCE_KEEP_DAYS_AFTER_CLOSE = "10";
    expect(keepDaysAfterClose()).toBe(10);
  });
});

import fs from "fs";
import path from "path";
describe("evidências no Google Drive (via script do robô)", () => {
  const UP = path.resolve(__dirname, "..", "uploads", "executions");
  const file = path.join(UP, "teste-drive.png");
  const realFetch = global.fetch;
  afterEach(() => { (global as any).fetch = realFetch; try { fs.unlinkSync(file); } catch {} delete process.env.DRIVE_UPLOAD_URL; delete process.env.DRIVE_UPLOAD_SECRET; });
  it("sobe pelo script, devolve link do Drive e apaga pelo id", async () => {
    process.env.DRIVE_UPLOAD_URL = "https://script.google.com/macros/s/ABC/exec";
    process.env.DRIVE_UPLOAD_SECRET = "frase-secreta-longa";
    fs.mkdirSync(UP, { recursive: true });
    fs.writeFileSync(file, Buffer.from("89504e470d0a1a0a", "hex"));
    const calls: any[] = [];
    (global as any).fetch = jest.fn(async (_u: string, init: any) => { const b = JSON.parse(init.body); calls.push(b); return { ok: true, status: 200, json: async () => ({ ok: true, id: "FILE123" }) }; });
    const url = await publishFile("/uploads/executions/teste-drive.png", "p1");
    expect(url).toBe("https://drive.google.com/file/d/FILE123/view");
    expect(calls[0]).toMatchObject({ action: "put", secret: "frase-secreta-longa" });
    expect(isR2Url(url)).toBe(true); // reconhecido como link do robô
    expect(await deleteByUrl(url!)).toBe(true);
    expect(calls[1]).toMatchObject({ action: "delete", id: "FILE123" });
    expect(await deleteByUrl("https://drive.google.com/file/d/OUTRO/view")).toBe(true); // qualquer link do Drive só é apagado pelo script, que confere a pasta
  });
  it("segredo curto não liga; falha do script não derruba: volta o caminho local", async () => {
    process.env.DRIVE_UPLOAD_URL = "https://script.google.com/macros/s/ABC/exec";
    process.env.DRIVE_UPLOAD_SECRET = "curto";
    expect(isR2Url("https://drive.google.com/file/d/X/view")).toBe(false);
    process.env.DRIVE_UPLOAD_SECRET = "frase-secreta-longa";
    fs.mkdirSync(UP, { recursive: true });
    fs.writeFileSync(file, Buffer.from("00", "hex"));
    (global as any).fetch = jest.fn(async () => ({ ok: false, status: 500, json: async () => ({ ok: false, error: "boom" }) }));
    expect(await publishFile("/uploads/executions/teste-drive.png", "p1")).toBe("/uploads/executions/teste-drive.png");
  });
});
