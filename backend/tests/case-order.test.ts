import { orderLevels, createdEntity } from "../src/services/case-order";
describe("ordem por dependência", () => {
  it("criar vem antes de usar", () => {
    const cases = [
      { title: "Vincular startups ao edital" },
      { title: "Inscrever startup em edital", preconditions: "Edital cadastrado" },
      { title: "Cadastrar startup válida" },
      { title: "Cadastrar edital válido" },
    ];
    const { levels } = orderLevels(cases);
    expect(levels[2]).toBe(0);
    expect(levels[3]).toBe(0);
    expect(levels[0]).toBeGreaterThan(0);
    expect(levels[1]).toBeGreaterThan(0);
  });
  it("detecta entidade", () => {
    expect(createdEntity({ title: "Cadastrar nova startup com dados válidos" })).toBe("startup");
    expect(createdEntity({ title: "Buscar documento" })).toBeNull();
  });
  it("sem dependência tudo no nível 0", () => {
    expect(orderLevels([{ title: "Buscar documento" }, { title: "Paginar lista" }]).levels).toEqual([0, 0]);
  });
});
describe("dependência explícita", () => {
  it("pré-cadastro exige startup; 'não pede startup' não depende", () => {
    const cases = [
      { title: "Membro — pré-cadastro exige startup associada" },
      { title: "Admin — pré-cadastro de Admin não pede startup nem edital" },
      { title: "Cadastrar nova startup com dados válidos" },
    ];
    const { levels } = orderLevels(cases);
    expect(levels[2]).toBe(0);
    expect(levels[0]).toBeGreaterThan(0);
    expect(levels[1]).toBe(0);
  });
});
