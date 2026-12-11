jest.mock("../src/config/db", () => ({ prisma: {} }));
import http from "http";
import { AddressInfo } from "net";
import { parseOpenApi } from "../src/services/api-spec.service";
import { generateApiCycles } from "../src/services/api-generator.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

const SPEC = `
openapi: 3.0.3
info: { title: Itens, version: "1" }
servers: [ { url: "http://x" } ]
paths:
  /itens:
    post:
      tags: [itens]
      requestBody: { required: true, content: { application/json: { schema: { type: object, required: [nome], properties: { nome: { type: string } } } } } }
      responses: { "201": { description: ok } }
  /itens/{id}:
    get:
      tags: [itens]
      parameters: [ { name: id, in: path, required: true, schema: { type: integer } } ]
      responses: { "200": { description: ok } }
    put:
      tags: [itens]
      parameters: [ { name: id, in: path, required: true, schema: { type: integer } } ]
      requestBody: { required: true, content: { application/json: { schema: { type: object, properties: { nome: { type: string } } } } } }
      responses: { "200": { description: ok } }
    delete:
      tags: [itens]
      parameters: [ { name: id, in: path, required: true, schema: { type: integer } } ]
      responses: { "204": { description: ok } }
`;

describe("ciclo de vida da API", () => {
  let server: http.Server;
  let port = 0;
  let deleteWorks = true;
  const db = new Map<number, any>();
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const send = (c: number, b?: unknown) => { res.writeHead(c, { "content-type": "application/json" }); res.end(b === undefined ? "" : JSON.stringify(b)); };
        const m = (req.url || "").match(/^\/itens(?:\/(\d+))?$/);
        if (!m) return send(404, {});
        if (req.method === "POST" && !m[1]) { const id = db.size + 1; db.set(id, { id, ...JSON.parse(raw) }); return send(201, { id }); }
        const id = Number(m[1]);
        if (req.method === "GET") return db.has(id) ? send(200, db.get(id)) : send(404, {});
        if (req.method === "PUT") { db.set(id, { ...db.get(id), ...JSON.parse(raw) }); return send(200, db.get(id)); }
        if (req.method === "DELETE") { if (deleteWorks) db.delete(id); return send(204); }
        send(405, {});
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const ctx = () => ({ baseUrl: `http://127.0.0.1:${port}`, allowWrites: true, authHeader: "Authorization", authPrefix: "Bearer " });
  const run = async (script: string) => {
    const page = { request: { fetch: async (url: string, o: any) => {
      const r = await fetch(url, { method: o.method, headers: o.headers, body: o.data ? JSON.stringify(o.data) : undefined });
      const text = await r.text();
      return { status: () => r.status, json: async () => JSON.parse(text) };
    } } };
    const expectFn = (a: unknown) => ({ toBe(e: unknown) { if (a !== e) throw new Error(String(a)); } });
    // eslint-disable-next-line no-new-func
    await new Function("page", "expect", "BASE_URL", "stepShot", `return (async () => { ${script}\n })();`)(page, expectFn, "", async () => {});
  };

  it("sem allowWrites não gera nada", () => {
    expect(generateApiCycles(parseOpenApi(SPEC), { ...ctx(), allowWrites: false })).toEqual([]);
  });
  it("gera um ciclo válido e ele passa em uma API correta", async () => {
    const [c] = generateApiCycles(parseOpenApi(SPEC), ctx());
    expect(c.key).toBe("ap:api:cycle:itens");
    expect(validateAutomationScript(c.script)).toEqual({ ok: true, reasons: [] });
    await run(c.script);
  });
  it("pega a API que não apaga de verdade", async () => {
    deleteWorks = false;
    const [c] = generateApiCycles(parseOpenApi(SPEC), ctx());
    await expect(run(c.script)).rejects.toThrow(/ainda responde HTTP 200/);
    deleteWorks = true;
  });
});
