import { sanitizeVerdict, textHash } from "../src/services/ai-judge";
import { sanitizeNewCases } from "../src/services/ai-casegen";

const screen = "Edital criado. Prazo de inscrição: 10/10/2026 a 01/10/2026";
test("evidência inventada vira incerto", () => {
  const v = sanitizeVerdict({ verdict: "falha", confidence: 0.95, reason: "x", evidence: "texto que não existe" }, screen);
  expect(v.verdict).toBe("incerto");
  expect(v.confidence).toBeLessThanOrEqual(0.3);
});
test("falha com evidência real é mantida", () => {
  const v = sanitizeVerdict({ verdict: "falha", confidence: 0.9, reason: "prazo invertido", evidence: "Prazo de inscrição: 10/10/2026 a 01/10/2026" }, screen);
  expect(v).toMatchObject({ verdict: "falha", confidence: 0.9 });
});
test("falha sem evidência vira incerto; certeza limitada a 0-1", () => {
  expect(sanitizeVerdict({ verdict: "falha", confidence: 5, evidence: "" }, screen).verdict).toBe("incerto");
  expect(sanitizeVerdict({ verdict: "ok", confidence: 5, evidence: "" }, screen).confidence).toBe(1);
  expect(sanitizeVerdict(null, screen).verdict).toBe("incerto");
});
test("hash estável", () => { expect(textHash("a")).toBe(textHash("a")); expect(textHash("a")).not.toBe(textHash("b")); });
test("novos casos: filtra lixo e normaliza", () => {
  const out = sanitizeNewCases({ cases: [{ title: "ok", kind: "limite", confidence: 2, steps: [{ action: "Acessar X", expected: "erro" }] }, { title: 1 }, { title: "sem passos", steps: [] }, { title: "kind ruim", kind: "zzz", steps: [{ action: "a" }] }] });
  expect(out).toHaveLength(2);
  expect(out[0]).toMatchObject({ kind: "limite", confidence: 1 });
  expect(out[1].kind).toBe("negativo");
});
