/**
 * Testa as rotas de projetos de verdade (Express + autenticação), com o
 * Prisma simulado — assim dá pra provar que "criar projeto" funciona sem
 * precisar de banco.
 */
import "express-async-errors";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "segredo-de-teste";

const prismaMock = {
  project: {
    create: jest.fn(),
    update: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    delete: jest.fn(),
  },
};
jest.mock("../src/config/db", () => ({ prisma: prismaMock }));

import projectsRouter from "../src/routes/projects.routes";

const app = express();
app.use(express.json());
app.use("/projects", projectsRouter);
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: "Erro interno do servidor" });
});

const auth = { Authorization: `Bearer ${jwt.sign({ sub: "u1", role: "ADMIN" }, "segredo-de-teste")}` };

beforeEach(() => jest.clearAllMocks());

describe("POST /projects", () => {
  it("exige login", async () => {
    const res = await request(app).post("/projects").send({ name: "X" });
    expect(res.status).toBe(401);
  });

  it("cria o projeto e NUNCA devolve a senha do login automático", async () => {
    prismaMock.project.create.mockImplementation(async ({ data }: any) => ({ id: "p1", ...data }));
    const res = await request(app)
      .post("/projects")
      .set(auth)
      .send({ name: "  Meu Projeto ", description: "", baseUrl: "meusite.com/", authUsername: "qa", authPassword: "segredo" });

    expect(res.status).toBe(201);
    expect(prismaMock.project.create.mock.calls[0][0].data).toMatchObject({
      name: "Meu Projeto",
      baseUrl: "https://meusite.com",
    });
    expect(res.body.authPassword).toBeUndefined();
    expect(res.body.hasAuthConfigured).toBe(true);
  });

  it("aceita só o nome (campos opcionais em branco)", async () => {
    prismaMock.project.create.mockImplementation(async ({ data }: any) => ({ id: "p2", ...data }));
    const res = await request(app).post("/projects").set(auth).send({ name: "Só nome", baseUrl: "" });
    expect(res.status).toBe(201);
    expect(prismaMock.project.create.mock.calls[0][0].data.baseUrl).toBeUndefined();
  });

  it("recusa nome vazio, nome gigante e URL inválida com mensagem clara", async () => {
    const semNome = await request(app).post("/projects").set(auth).send({ name: "   " });
    expect(semNome.status).toBe(400);
    expect(semNome.body.error).toMatch(/Nome/);

    const gigante = await request(app).post("/projects").set(auth).send({ name: "a".repeat(121) });
    expect(gigante.status).toBe(400);

    const urlRuim = await request(app).post("/projects").set(auth).send({ name: "Ok", baseUrl: "ftp://x" });
    expect(urlRuim.status).toBe(400);
    expect(urlRuim.body.error).toMatch(/http/);
    expect(prismaMock.project.create).not.toHaveBeenCalled();
  });

  it("devolve 500 em JSON (não fica pendurado) quando o banco falha", async () => {
    prismaMock.project.create.mockRejectedValue(new Error("banco fora do ar"));
    const res = await request(app).post("/projects").set(auth).send({ name: "Falha" });
    expect(res.status).toBe(500);
    expect(res.body.error).toBeTruthy();
  });
});

describe("PUT /projects/:id", () => {
  it("campo em branco limpa a URL; campo ausente mantém; senha em branco mantém", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "p1" });
    prismaMock.project.update.mockImplementation(async ({ data }: any) => ({ id: "p1", ...data }));

    await request(app).put("/projects/p1").set(auth).send({ name: "Novo", baseUrl: "", authPassword: "" });
    const data = prismaMock.project.update.mock.calls[0][0].data;
    expect(data.name).toBe("Novo");
    expect(data.baseUrl).toBeNull();
    expect("authPassword" in data).toBe(false);
    expect("authUsername" in data).toBe(false);
  });

  it("404 quando o projeto não existe", async () => {
    prismaMock.project.findUnique.mockResolvedValue(null);
    const res = await request(app).put("/projects/nao-existe").set(auth).send({ name: "x" });
    expect(res.status).toBe(404);
  });

  it("recusa URL inválida", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "p1" });
    const res = await request(app).put("/projects/p1").set(auth).send({ baseUrl: "http://" });
    expect(res.status).toBe(400);
  });
});

describe("GET /projects", () => {
  it("lista sem expor senhas", async () => {
    prismaMock.project.findMany.mockResolvedValue([{ id: "p1", name: "A", authUsername: "qa", authPassword: "x" }]);
    const res = await request(app).get("/projects").set(auth);
    expect(res.status).toBe(200);
    expect(res.body[0].authPassword).toBeUndefined();
    expect(res.body[0].hasAuthConfigured).toBe(true);
  });
});
