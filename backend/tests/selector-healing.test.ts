import { bestSelector, failedSelectorFrom, hintFromSelector, rank, Candidate } from "../src/services/selector-healing.service";

const c = (o: Partial<Candidate>): Candidate => ({ tag: "button", id: "", name: "", testid: "", aria: "", placeholder: "", text: "", role: "", type: "", ...o });

describe("sugestão de seletores", () => {
  it("extrai o seletor da mensagem de erro do Playwright", () => {
    expect(failedSelectorFrom("page.click: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('#btn-salvar')\n")).toBe("#btn-salvar");
    expect(failedSelectorFrom("locator.fill: Timeout\n  - waiting for locator('[name=\"email\"]').first()\n")).toBe('[name="email"]');
    expect(failedSelectorFrom("algo sem seletor")).toBeNull();
  });

  it("lê palavras-chave de id, atributos, texto e papel", () => {
    expect(hintFromSelector("#btn-salvar").words).toEqual(expect.arrayContaining(["btn", "salvar"]));
    expect(hintFromSelector('[data-testid="save-user"]').words).toEqual(["save", "user"]);
    expect(hintFromSelector('role=button[name="Salvar"]')).toMatchObject({ role: "button", words: ["salvar"] });
  });

  it("sugere o elemento parecido quando o id mudou", () => {
    const r = rank("#btn-salvar", [c({ id: "save" }), c({ id: "btn-salvar-novo", text: "Salvar" }), c({ id: "cancelar", text: "Cancelar" })]);
    expect(r[0].selector).toBe("#btn-salvar-novo");
    expect(r.map((x) => x.selector)).not.toContain("#cancelar");
  });

  it("não sugere o mesmo seletor nem coisas sem parentesco", () => {
    expect(rank("#a1", [c({ id: "zzz" })])).toEqual([]);
    expect(rank('[name="email"]', [c({ tag: "input", name: "email" })])).toEqual([]);
  });

  it("prefere data-testid, depois id, name, papel+nome", () => {
    expect(bestSelector(c({ testid: "x", id: "y" }))).toBe('[data-testid="x"]');
    expect(bestSelector(c({ id: "y" }))).toBe("#y");
    expect(bestSelector(c({ tag: "input", name: "n" }))).toBe('input[name="n"]');
    expect(bestSelector(c({ role: "button", text: "Salvar" }))).toBe('role=button[name="Salvar"]');
  });
});
