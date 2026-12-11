import { appendHistory, compareFailure, errorSignature, relatedKey, retestNoteText, HISTORY_HEADER } from "../src/services/bug-history";

describe("histórico de retestes", () => {
  it("compara erro igual ignorando números", () => {
    expect(compareFailure("Esperei 30 s por #btn e ele não apareceu", "Esperei 12 s por #btn e ele não apareceu")).toBe("mesmo");
    expect(compareFailure("O servidor respondeu HTTP 500 em GET /a", "Texto “Salvo” não apareceu")).toBe("novo");
    expect(compareFailure("", "x")).toBe("novo");
    expect(errorSignature("Tempo 4,2 s")).toBe("tempo #");
  });
  it("acha a chave de bugs relacionados", () => {
    expect(relatedKey("O servidor respondeu HTTP 500 em GET /api/usuarios?x=1. A ação")).toBe("500 /api/usuarios");
    expect(relatedKey("outro erro")).toBe(null);
  });
  it("escreve notas claras", () => {
    const d = new Date("2026-10-21T15:00:00Z");
    expect(retestNoteText({ kind: "mesmo", date: d, actual: "X falhou" })).toContain("CONTINUA");
    expect(retestNoteText({ kind: "novo", date: d, actual: "Y", previousActual: "X" })).toContain("OUTRO motivo");
    expect(retestNoteText({ kind: "passou", date: d })).toContain("PASSOU");
    expect(retestNoteText({ kind: "novo", date: d, related: ["[A] bug"] })).toContain("Possivelmente relacionado a: [A] bug");
  });
  it("cria a seção antes do rodapé e acumula", () => {
    const base = "RESUMO\nx\n\n— Gerado automaticamente pelo QA Autopilot. Confirme.";
    const a = appendHistory(base, "• 1 — a");
    expect(a.indexOf(HISTORY_HEADER)).toBeLessThan(a.indexOf("— Gerado"));
    const b = appendHistory(a, "• 2 — b");
    expect(b.match(/HISTÓRICO/g)?.length).toBe(1);
    expect(b).toContain("• 1 — a\n• 2 — b");
    expect(b).toContain("— Gerado automaticamente");
    let c = b;
    for (let i = 0; i < 20; i++) c = appendHistory(c, `• n${i} — z`);
    expect((c.match(/^• /gm) || []).length).toBe(12);
  });
});

describe("validação humana", () => {
  it("as notas pedem validação do QA humano", () => {
    expect(retestNoteText({ kind: "passou", date: new Date() })).toContain("QA humano");
    expect(retestNoteText({ kind: "mesmo", date: new Date() })).toContain("QA humano");
  });
});
