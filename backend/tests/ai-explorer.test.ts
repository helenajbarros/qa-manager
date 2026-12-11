import { sanitizePlan, sanitizeFill } from "../src/services/ai-explorer";
describe("exploração por IA: validação da resposta", () => {
  it("só aceita posições que existem, sem repetir, até o máximo", () => {
    expect(sanitizePlan({ click: [2, 2, 9, -1, "1", 0, 3] }, 4, 3)).toEqual({ click: [2, 1, 0], note: undefined });
  });
  it("resposta inválida vira null", () => {
    expect(sanitizePlan(null, 3, 3)).toBeNull();
    expect(sanitizePlan({ click: "a" }, 3, 3)).toBeNull();
  });
  it("valores só de campos existentes e em linha única", () => {
    expect(sanitizeFill({ values: { "0": "Acme\nX", "7": "x", "1": 5 } }, 3)).toEqual({ 0: "Acme X", 1: "5" });
  });
});

import { selectLearnable } from "../src/services/ai-explorer";
describe("selectLearnable", () => {
  test("guarda só valores reaproveitáveis", () => {
    const out = selectLearnable([
      { key: "descricao", type: "text", value: "Projeto de teste" },
      { key: "email", type: "email", value: "a@b.com" },
      { key: "cpf", type: "cpf", value: "123" },
      { key: "senha", type: "text", value: "x" },
      { key: "nome_do_responsavel", type: "text", value: "Ana" },
      { key: "cidade", type: "city", value: "João Pessoa" },
      { key: "cidade", type: "city", value: "Outra" },
      { key: "vazio", type: "text", value: "  " },
    ]);
    expect(out.map((x) => x.key)).toEqual(["descricao", "cidade"]);
    expect(out[1].value).toBe("João Pessoa");
  });
});
