jest.mock("../src/config/db", () => ({ prisma: {} }));
import http from "http";
import { AddressInfo } from "net";
import { parseOpenApi, parseSpecText } from "../src/services/api-spec.service";
import { generateApiTests, apiTestToGenerated, sampleValue } from "../src/services/api-generator.service";
import { validateAutomationScript } from "../src/services/script-safety.service";
import { planApiCycles } from "../src/services/api-generator.service";
import { buildApiExport } from "../src/services/export";

const YAML = `
openapi: 3.0.3
info: { title: Pets API, version: "1.0" }
servers: [ { url: "https://api.exemplo.com/v1" } ]
security: [ { bearerAuth: [] } ]
components:
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties:
        id: { type: integer }
        name: { type: string }
        tag: { type: string, nullable: true }
paths:
  /pets:
    get:
      tags: [pets]
      parameters: [ { name: limit, in: query, required: true, schema: { type: integer } } ]
      responses:
        "200": { description: ok, content: { application/json: { schema: { type: array, items: { $ref: "#/components/schemas/Pet" } } } } }
    post:
      tags: [pets]
      requestBody:
        required: true
        content: { application/json: { schema: { type: object, required: [name], properties: { name: { type: string }, age: { type: integer } } } } }
      responses: { "201": { description: created } }
  /pets/{id}:
    get:
      tags: [pets]
      parameters: [ { name: id, in: path, required: true, schema: { type: integer } } ]
      responses: { "200": { description: ok, content: { application/json: { schema: { $ref: "#/components/schemas/Pet" } } } }, "404": { description: nf } }
  /health:
    get: { tags: [infra], security: [], responses: { "200": { description: ok } } }
`;
const ctx = { baseUrl: "https://api.exemplo.com/v1", allowWrites: false, authHeader: "Authorization", authPrefix: "Bearer " };

describe("contrato OpenAPI", () => {
  it("lê YAML e JSON, resolve $ref e identifica endpoints protegidos", () => {
    const m = parseOpenApi(YAML);
    expect(m.endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(["GET /pets", "POST /pets", "GET /pets/{id}", "GET /health"]);
    expect(m.endpoints[0].responses["200"]?.items?.properties?.name?.type).toBe("string");
    expect(m.endpoints.find((e) => e.path === "/health")?.secured).toBe(false);
    expect(m.endpoints[0].secured).toBe(true);
    expect(parseOpenApi(JSON.stringify(parseSpecText(YAML))).endpoints.length).toBe(4);
  });

  it("rejeita o que não é um contrato", () => {
    expect(() => parseOpenApi("{}")).toThrow(/OpenAPI/);
    expect(() => parseSpecText("")).toThrow();
  });

  it("lê Swagger 2.0", () => {
    const m = parseOpenApi({ swagger: "2.0", info: { title: "x", version: "1" }, host: "h.com", basePath: "/api", schemes: ["https"], paths: { "/a": { post: { parameters: [{ in: "body", name: "b", required: true, schema: { type: "object", required: ["n"], properties: { n: { type: "string" } } } }], responses: { "201": { description: "ok" } } } } } });
    expect(m.servers).toEqual(["https://h.com/api"]);
    expect(m.endpoints[0].body?.schema.required).toEqual(["n"]);
  });
});

describe("geração de testes de API", () => {
  it("por padrão não gera testes que alteram dados", () => {
    const { tests, skippedWrites } = generateApiTests(parseOpenApi(YAML), ctx);
    expect(tests.every((t) => !t.mutating)).toBe(true);
    expect(skippedWrites).toBeGreaterThan(0);
    expect(tests.map((t) => t.kind)).toEqual(expect.arrayContaining(["happy", "auth", "required-param", "notfound"]));
  });

  it("com allowWrites gera corpo sem campo obrigatório e tipo errado", () => {
    const { tests } = generateApiTests(parseOpenApi(YAML), { ...ctx, allowWrites: true });
    const rb = tests.find((t) => t.kind === "required-body")!;
    expect(rb.body).toEqual({ age: 1 });
    expect(tests.find((t) => t.kind === "wrong-type")!.body).toMatchObject({ age: "texto-no-lugar-de-integer" });
  });

  it("endpoint público não ganha teste de autenticação; protegido usa variável do token", () => {
    const { tests } = generateApiTests(parseOpenApi(YAML), ctx);
    expect(tests.filter((t) => t.kind === "auth").some((t) => t.path === "/health")).toBe(false);
    expect(tests.find((t) => t.path === "/pets" && t.kind === "happy")!.headers.Authorization).toBe("Bearer {{api.senha}}");
  });

  it("valores de exemplo respeitam formato e limites", () => {
    expect(sampleValue({ type: "string", format: "email" })).toContain("@");
    expect(sampleValue({ type: "string", minLength: 12 })).toHaveLength(12);
    expect(sampleValue({ type: "integer", minimum: 5 })).toBe(5);
    expect(sampleValue({ enum: ["a", "b"] })).toBe("a");
  });

  it("scripts gerados passam na validação de segurança", () => {
    const { tests } = generateApiTests(parseOpenApi(YAML), { ...ctx, allowWrites: true });
    for (const t of tests) {
      const g = apiTestToGenerated(t, ctx);
      expect(validateAutomationScript(g.script)).toEqual({ ok: true, reasons: [] });
      expect(g.tags).toEqual(expect.arrayContaining(["api", "autopilot"]));
    }
  });
});

describe("execução do script de API (HTTP real, página falsa)", () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const send = (c: number, b?: unknown) => { res.writeHead(c, { "content-type": "application/json" }); res.end(b === undefined ? "" : JSON.stringify(b)); };
      const url = new URL(req.url || "/", "http://x");
      if (url.pathname === "/health") return send(200, { ok: true });
      if (req.headers.authorization !== "Bearer tok") return send(401, {});
      if (url.pathname === "/pets") return url.searchParams.get("limit") ? send(200, [{ id: 1, name: "Rex", tag: null }]) : send(400, {});
      if (url.pathname === "/pets/1") return send(200, { id: 1 }); // sem "name" → viola o schema
      send(404, {});
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const run = async (script: string) => {
    const fakePage = {
      request: {
        fetch: async (url: string, o: any) => {
          const r = await fetch(url, { method: o.method, headers: o.headers, body: o.data ? JSON.stringify(o.data) : undefined });
          const text = await r.text();
          return { status: () => r.status, json: async () => JSON.parse(text) };
        },
      },
    };
    const expectFn = (actual: unknown) => ({ toBe(e: unknown) { if (actual !== e) throw new Error(String(actual)); } });
    // eslint-disable-next-line no-new-func
    await new Function("page", "expect", "BASE_URL", "stepShot", `return (async () => { ${script}\n })();`)(fakePage, expectFn, "", async () => {});
  };
  const mk = (path: string, kind: string) => {
    const c = { ...ctx, baseUrl: `http://127.0.0.1:${port}` };
    const t = generateApiTests(parseOpenApi(YAML), c).tests.find((x) => x.path === path && x.kind === kind)!;
    return apiTestToGenerated(t, c).script.replace("{{api.senha}}", "tok");
  };

  it("caminho feliz passa, auth sem token passa, 404 passa", async () => {
    await run(mk("/pets", "happy"));
    await run(mk("/pets", "auth"));
    await run(mk("/pets/{id}", "notfound"));
    await run(mk("/health", "happy"));
  });

  it("falha quando a resposta não segue o contrato", async () => {
    await expect(run(mk("/pets/{id}", "happy"))).rejects.toThrow(/obrigat/);
  });

  it("falha com o status errado e diz qual foi", async () => {
    await expect(run(mk("/pets", "happy").replace("tok", "errado"))).rejects.toThrow(/Status 401/);
  });
});

describe("exportação dos testes de API", () => {
  const model = parseOpenApi(YAML);
  const { tests } = generateApiTests(model, { ...ctx, allowWrites: true });
  const input = { projectName: "Pets", model, baseUrl: ctx.baseUrl, tests, authHeader: "Authorization" };

  it("gera os 4 formatos sem vazar token", async () => {
    for (const format of ["playwright", "postman", "pytest", "restassured"] as const) {
      const { files } = await buildApiExport(input, format, { envPrefix: "QA", envStyle: "en" });
      const text = [...files.values()].join("\n");
      expect(text).not.toContain("{{api.senha}}");
      expect(files.has("README.md")).toBe(true);
      if (format !== "postman") expect(files.get(".env.example")).toContain("QA_API_PASSWORD=");
    }
  });

  it("REST Assured avisa que não foi compilado", async () => {
    const r = await buildApiExport(input, "restassured", {});
    expect(r.warnings.join(" ")).toMatch(/compilad/);
    expect([...r.files.keys()]).toEqual(expect.arrayContaining(["pom.xml", "src/test/java/api/tests/PetsApiTest.java"]));
  });
});

describe("exportação do ciclo de vida encadeado", () => {
  const model = parseOpenApi(YAML);
  const wctx = { ...ctx, allowWrites: true };
  const cycles = planApiCycles(model, wctx);
  const { tests } = generateApiTests(model, wctx);
  const input = { projectName: "Pets", model, baseUrl: ctx.baseUrl, tests, authHeader: "Authorization", cycles };

  it("só planeja ciclos com escrita liberada", () => {
    expect(cycles.length).toBeGreaterThan(0);
    expect(planApiCycles(model, ctx)).toEqual([]);
  });

  it("sai nos 4 formatos, com as mesmas mensagens e sem vazar token", async () => {
    for (const format of ["playwright", "postman", "pytest", "restassured"] as const) {
      const { files } = await buildApiExport(input, format, { envPrefix: "QA", envStyle: "en" });
      const text = [...files.values()].join("\n");
      expect(text).not.toContain("{{api.senha}}");
      expect(text).toContain("a criação não devolveu um id");
      expect(text).toContain("o item consultado tem id diferente do criado");
      if (cycles[0].remove) expect(text).toMatch(/404/);
      expect(files.get("README.md")).toMatch(/ciclo de vida/i);
    }
  });

  it("sem ciclos, nada muda", async () => {
    const { files } = await buildApiExport({ ...input, cycles: [] }, "pytest", {});
    expect(files.has("tests/test_ciclos.py")).toBe(false);
  });

  it("arquivos gerados são válidos (python, json, ts)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { execFileSync } = require("child_process");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require("fs"); const os = require("os"); const path = require("path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cyc-"));
    const py = await buildApiExport(input, "pytest", {});
    fs.writeFileSync(path.join(dir, "t.py"), py.files.get("tests/test_ciclos.py")!);
    fs.writeFileSync(path.join(dir, "c.py"), py.files.get("support/cycle.py")!);
    execFileSync("python3", ["-m", "py_compile", path.join(dir, "t.py"), path.join(dir, "c.py")]);
    const pm = await buildApiExport(input, "postman", {});
    const col = [...pm.files.entries()].find(([k]) => k.endsWith("collection.json"))!;
    const parsed = JSON.parse(col[1]);
    const folder = parsed.item.find((i: any) => /ciclo/i.test(i.name));
    expect(folder.item[0].item.length).toBeGreaterThanOrEqual(2);
    for (const it of folder.item[0].item) new Function(it.event[0].script.exec.join("\n"));
    const ts = await buildApiExport(input, "playwright", {});
    const out = require("typescript").transpileModule(ts.files.get("tests/ciclos.api.spec.ts")!, { reportDiagnostics: true });
    expect(out.diagnostics).toHaveLength(0);
  });
});

describe("URL base da API", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { checkBaseUrl } = require("../src/services/api-project.service");
  it("aceita só o servidor", () => {
    expect(checkBaseUrl("http://localhost:3002/")).toBe("http://localhost:3002");
    expect(checkBaseUrl("https://api.x.com/v1")).toBe("https://api.x.com/v1");
  });
  it("recusa link de contrato ou de docs", () => {
    expect(() => checkBaseUrl("http://localhost:3002/api/docs.json")).toThrow(/contrato/);
    expect(() => checkBaseUrl("http://x.com/swagger.yaml")).toThrow();
    expect(() => checkBaseUrl("http://x.com/api/docs")).toThrow();
    expect(() => checkBaseUrl("localhost:3002")).toThrow(/http/);
  });
});
