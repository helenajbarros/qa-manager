import { redactBody, redactHeaders, describeFailures, toHar, isRelevantFailure } from "../src/services/network-evidence";
import { bugDescription, absUrl } from "../src/services/bug-writer";

describe("network-evidence", () => {
  it("oculta segredos no corpo", () => {
    const r = redactBody('{"email":"a@b.com","password":"123456","token":"abc","msg":"erro"}');
    expect(r).not.toContain("123456");
    expect(r).not.toContain("a@b.com");
    expect(r).toContain("erro");
    expect(redactBody("Bearer abc.def.ghi e cpf 123.456.789-09")).toBe("Bearer [oculto] e cpf [cpf oculto]");
  });
  it("cabeçalhos: esconde autorização e mantém só os úteis", () => {
    expect(redactHeaders({ Authorization: "Bearer x", Cookie: "s=1", Accept: "*/*", "X-Foo": "1" }, "request")).toEqual({ authorization: "[oculto]", cookie: "[oculto]", accept: "*/*" });
    expect(redactHeaders({ "set-cookie": "a=1", "content-type": "application/json", "x-request-id": "r1" }, "response")).toEqual({ "content-type": "application/json", "x-request-id": "r1" });
  });
  it("só falhas relevantes", () => {
    expect(isRelevantFailure(500, "image")).toBe(true);
    expect(isRelevantFailure(404, "image")).toBe(false);
    expect(isRelevantFailure(422, "fetch")).toBe(true);
    expect(isRelevantFailure(200, "fetch")).toBe(false);
  });
  it("HAR e descrição do bug", () => {
    const f = [{ method: "POST", url: "https://x.com/api/startups?a=1", status: 500, statusText: "Internal Server Error", durationMs: 812, responseBody: "falha interna", responseHeaders: { "x-request-id": "abc" } }];
    const har: any = toHar(f);
    expect(har.log.entries[0].response.status).toBe(500);
    expect(describeFailures(f)[0]).toContain("POST /api/startups?a=1 → HTTP 500 Internal Server Error, 812 ms");
    const d = bugDescription({ module: "Startups", testTitle: "t", steps: [], severity: "MAJOR", priority: "HIGH", netDetails: f, harUrl: "/uploads/har/a.har", evidence: { screenshot: "/uploads/executions/p.png" } } as any);
    expect(d).toContain("Chamada que falhou");
    expect(d).toContain("resposta: falha interna");
    expect(d).toContain(absUrl("/uploads/har/a.har"));
    expect(d).toMatch(/Print: https?:\/\//);
  });
});
