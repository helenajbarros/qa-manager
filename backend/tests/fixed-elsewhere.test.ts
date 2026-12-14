import { fixedElsewhere, fixedElsewhereNote } from "../src/services/fixed-elsewhere";
import { detectEnvLabel } from "../src/services/env-label";

const run = (url: string, day: number, status: string) => ({ createdAt: new Date(2026, 11, day), startUrl: url, report: { tests: [{ key: "k1", title: "Login", status }] } });
const hml = detectEnvLabel("https://homolog.x.com");
const now = [{ key: "k1", title: "Login", status: "FAILED" }];

describe("fixed-elsewhere", () => {
  it("falhou em staging, passou depois, ainda falha em homologação → alerta", () => {
    const m = fixedElsewhere([run("https://staging.x.com", 1, "FAILED"), run("https://staging.x.com", 5, "PASSED")], hml, now);
    expect(m.get("k1")?.env.label).toBe("Staging");
    expect(fixedElsewhereNote(m.get("k1")!, hml!)).toMatch(/CORRIGIDO em Staging.*falha em Homologação/s);
  });
  it("ainda falha em staging → sem alerta", () => {
    expect(fixedElsewhere([run("https://staging.x.com", 1, "FAILED"), run("https://staging.x.com", 5, "FAILED")], hml, now).size).toBe(0);
  });
  it("sempre passou em staging (nunca falhou) → sem alerta", () => {
    expect(fixedElsewhere([run("https://staging.x.com", 1, "PASSED")], hml, now).size).toBe(0);
  });
  it("falhou, corrigiu e voltou a falhar em staging → sem alerta", () => {
    expect(fixedElsewhere([run("https://staging.x.com", 1, "FAILED"), run("https://staging.x.com", 3, "PASSED"), run("https://staging.x.com", 6, "FAILED")], hml, now).size).toBe(0);
  });
  it("rodadas do próprio ambiente não contam", () => {
    expect(fixedElsewhere([run("https://homolog.x.com", 1, "FAILED"), run("https://homolog.x.com", 5, "PASSED")], hml, now).size).toBe(0);
  });
  it("sem ambiente reconhecido → nada", () => {
    expect(fixedElsewhere([run("https://staging.x.com", 1, "FAILED"), run("https://staging.x.com", 5, "PASSED")], null, now).size).toBe(0);
  });
});
