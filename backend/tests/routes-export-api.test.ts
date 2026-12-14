/** Rotas novas (exportação com opções e testes de API) com Express + autenticação reais e Prisma simulado. */
import "express-async-errors";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import JSZip from "jszip";

process.env.JWT_SECRET = "segredo-de-teste";

const prismaMock: any = {
  project: { findUnique: jest.fn() },
  testCase: { findMany: jest.fn() },
  execution: { findFirst: jest.fn() },
  testData: { findMany: jest.fn(), findUnique: jest.fn(), upsert: jest.fn() },
  autopilotRun: { findFirst: jest.fn() },
  apiSpec: { upsert: jest.fn(), findUnique: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
};
jest.mock("../src/config/db", () => ({ prisma: prismaMock }));
jest.mock("../src/config/queue", () => ({ executionQueue: { add: jest.fn() } }));

import autopilotRouter from "../src/routes/autopilot.routes";
import apiSpecRouter from "../src/routes/api-spec.routes";

const app = express();
app.use(express.json());
app.use("/autopilot", autopilotRouter);
app.use("/api-spec", apiSpecRouter);
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(500).json({ error: err.message }));

const auth = { Authorization: `Bearer ${jwt.sign({ sub: "u1", role: "ADMIN" }, "segredo-de-teste")}` };
const SPEC = JSON.stringify({ openapi: "3.0.0", info: { title: "T", version: "1" }, servers: [{ url: "https://api.t.com" }], paths: { "/ping": { get: { responses: { "200": { description: "ok" } } } } } });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Meu Sistema", baseUrl: "https://app.t.com", authLoginUrl: null, authUsername: null });
});

describe("exportação com opções", () => {
  it("exige login", async () => {
    expect((await request(app).get("/autopilot/export/options")).status).toBe(401);
  });

  it("lista ferramentas e estilos", async () => {
    const res = await request(app).get("/autopilot/export/options").set(auth);
    expect(res.body.frameworks.map((f: any) => f.id)).toEqual(["playwright", "cypress", "playwright-python", "playwright-java", "selenium-java"]);
  });

  it("gera o zip com as opções escolhidas (Cypress + inglês + prefixo QA)", async () => {
    prismaMock.testCase.findMany.mockResolvedValue([
      { id: "t1", title: "Home abre", module: "Home", automationScript: "await page.goto(BASE_URL + '/');", tags: ["autopilot"], },
    ]);
    prismaMock.execution.findFirst.mockResolvedValue({ status: "PASSED" });
    prismaMock.testData.findMany.mockResolvedValue([{ name: "admin", data: { username: "a@b.c" } }]);
    prismaMock.autopilotRun.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .post("/autopilot/export")
      .set(auth)
      .buffer(true)
      .parse((r, cb) => { const chunks: Buffer[] = []; r.on("data", (c) => chunks.push(c)); r.on("end", () => cb(null, Buffer.concat(chunks))); })
      .send({ projectId: "p1", options: { framework: "cypress", language: "en", envPrefix: "qa", envStyle: "en" } });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toContain("meu_sistema-cypress.zip");
    const zip = await JSZip.loadAsync(res.body as Buffer);
    const names = Object.keys(zip.files);
    expect(names).toEqual(expect.arrayContaining(["meu_sistema-cypress/cypress.config.ts", "meu_sistema-cypress/cypress/e2e/home/home.cy.ts"]));
    expect(await zip.file("meu_sistema-cypress/.env.example")!.async("string")).toContain("QA_ADMIN_PASSWORD=");
    // testes de API têm exportação própria: não entram no projeto de interface
    expect(prismaMock.testCase.findMany.mock.calls[0][0].where.NOT).toEqual({ tags: { has: "api" } });
  });

  it("pede projectId", async () => {
    expect((await request(app).post("/autopilot/export").set(auth).send({})).status).toBe(400);
  });
});

describe("rotas de API", () => {
  it("importa o contrato e devolve o resumo", async () => {
    prismaMock.apiSpec.upsert.mockImplementation(async ({ create }: any) => ({ id: "s1", updatedAt: new Date(), allowWrites: false, authHeader: "Authorization", authPrefix: "Bearer ", ...create }));
    const res = await request(app).post("/api-spec").set(auth).send({ projectId: "p1", text: SPEC });
    expect(res.status).toBe(201);
    expect(res.body.spec.endpoints).toBe(1);
    expect(res.body.spec.baseUrl).toBe("https://api.t.com");
    expect(res.body.spec.tests).toBe(1); // endpoint público sem parâmetros: só o caminho feliz
  });

  it("recusa contrato inválido com mensagem clara", async () => {
    const res = await request(app).post("/api-spec").set(auth).send({ projectId: "p1", text: '{"foo":1}' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/OpenAPI/);
  });

  it("recusa formato de exportação desconhecido", async () => {
    const res = await request(app).post("/api-spec/export").set(auth).send({ projectId: "p1", format: "selenium" });
    expect(res.status).toBe(400);
  });

  it("não aceita URL que não seja http(s)", async () => {
    const res = await request(app).post("/api-spec").set(auth).send({ projectId: "p1", url: "file:///etc/passwd" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/http/);
  });
});
