import { buildGraph, changedModules, analyzeImpact, impactMessage, normField } from "../src/services/impact";

const modOf = (p: string) => (p.split("/").filter(Boolean)[0] || "Home").replace(/[-_]/g, " ");
const pages = [
  { path: "/clientes", title: "Clientes", fields: ["nome", "cpf", "cliente_id"] },
  { path: "/pedidos", title: "Pedidos", fields: ["nome", "cliente", "total"] },
  { path: "/relatorios", title: "Relatórios", fields: ["periodo"] },
  { path: "/estoque", title: "Estoque", fields: ["nome", "produto"] },
];

describe("impacto entre módulos", () => {
  it("normaliza nomes de campo (acento, id, caixa)", () => {
    expect(normField("Cliente_ID")).toBe("cliente");
    expect(normField("Código")).toBe("codigo");
    expect(normField("  Preço Unitário ")).toBe("preco unitario");
  });

  it("campo genérico (nome) não cria ligação; campo de negócio (cliente) cria", () => {
    const g = buildGraph(pages, modOf, [], []);
    expect(g.get("clientes")?.get("pedidos")?.size).toBe(1);
    expect([...g.get("clientes")!.get("pedidos")!][0]).toContain("cliente");
    expect(g.get("estoque")).toBeUndefined();
  });

  it("navegação liga os dois módulos e a ligação ensinada vale no sentido dito", () => {
    const g = buildGraph(pages, modOf, [{ from: "estoque", to: "pedidos" }], [{ from: "relatorios", to: "estoque" }]);
    expect(g.get("pedidos")?.has("estoque")).toBe(true);
    expect(g.get("relatorios")?.has("estoque")).toBe(true);
    expect(g.get("estoque")?.has("relatorios")).toBe(false);
  });

  it("detecta o que mudou: campo novo, tela nova, menu e regressão", () => {
    const ch = changedModules(
      { newPages: ["/novidade"], removedPages: [], newMenu: ["Metas → /metas"], removedMenu: [], newFields: [{ page: "/clientes", field: "cpf" }] },
      ["pedidos"],
      modOf
    );
    expect(ch.get("clientes")![0]).toContain("campo novo");
    expect(ch.has("novidade")).toBe(true);
    expect(ch.get("metas")![0]).toContain("menu novo");
    expect(ch.get("pedidos")).toEqual(["testes que passavam agora falham"]);
  });

  it("avisa quem pode ter sido afetado, marca fora do reteste e ignora quem também mudou", () => {
    const g = buildGraph(pages, modOf, [], [{ from: "clientes", to: "relatorios" }]);
    const ch = changedModules({ newPages: [], removedPages: [], newMenu: [], removedMenu: [], newFields: [{ page: "/clientes", field: "cpf" }] }, [], modOf);
    const r = analyzeImpact(ch, g, ["relatorios"]);
    expect(r).toHaveLength(1);
    expect(r[0].mayAffect.map((a) => a.module)).toEqual(["pedidos", "relatorios"]);
    expect(r[0].mayAffect.find((a) => a.module === "relatorios")!.outOfScope).toBe(true);
    const msg = impactMessage(r[0]);
    expect(msg).toContain("“clientes” teve alterações");
    expect(msg).toContain("relatorios (fora do reteste!)");
    // se pedidos também mudou, não é "possível efeito": já está sendo olhado
    const both = changedModules(null, ["clientes", "pedidos"], modOf);
    expect(analyzeImpact(both, g, []).flatMap((i) => i.mayAffect.map((a) => a.module))).not.toContain("pedidos");
  });

  it("sem mudanças ou sem ligações, nada a avisar", () => {
    expect(analyzeImpact(new Map(), buildGraph(pages, modOf, [], []), [])).toEqual([]);
    expect(analyzeImpact(changedModules(null, ["estoque"], modOf), buildGraph(pages, modOf, [], []), [])).toEqual([]);
  });
});

import { effectiveExcluded } from "../src/services/impact";
describe("reteste ampliado pelo impacto", () => {
  const impact = [{ changed: "clientes", why: ["campo novo"], mayAffect: [{ module: "pedidos", because: ["x"], outOfScope: true }, { module: "estoque", because: ["y"], outOfScope: false }] }];
  it("inclui só os desmarcados que podem ter sido afetados", () => {
    const r = effectiveExcluded(["pedidos", "relatorios"], impact, true);
    expect(r.excluded).toEqual(["relatorios"]);
    expect(r.autoIncluded).toEqual([{ module: "pedidos", because: "clientes" }]);
  });
  it("com a opção desligada, ou sem exclusões, nada muda", () => {
    expect(effectiveExcluded(["pedidos"], impact, false)).toEqual({ excluded: ["pedidos"], autoIncluded: [] });
    expect(effectiveExcluded([], impact, true).autoIncluded).toEqual([]);
  });
});

import { specHostMismatch } from "../src/services/spec-host";
describe("contrato de API de outro sistema", () => {
  it("mesmo host ou subdomínios do mesmo sistema: sem aviso", () => {
    expect(specHostMismatch("https://app.pthi.com", "https://api.pthi.com/v1")).toBeNull();
    expect(specHostMismatch("https://pthi.com", "https://pthi.com/api")).toBeNull();
    expect(specHostMismatch("https://www.pthi.com", "https://pthi.com")).toBeNull();
    expect(specHostMismatch("https://x.com", null)).toBeNull();
  });
  it("outro sistema: avisa", () => {
    expect(specHostMismatch("https://pthi.com.br", "https://qa-manager-api.onrender.com")).toEqual({ app: "pthi.com.br", api: "qa-manager-api.onrender.com" });
  });
});

import { looksLikeTestEnv } from "../src/services/spec-host";
describe("ambiente de homologação", () => {
  it("reconhece teste/homologação/local e trata o resto como produção", () => {
    for (const u of ["http://localhost:3000", "http://host.docker.internal:3000", "https://pthi-hml.exemplo.com", "https://homolog.pthi.com.br", "https://staging.x.com", "https://app.dev.x.com"]) expect(looksLikeTestEnv(u)).toBe(true);
    for (const u of ["https://pthi.com.br", "https://qa-manager-api.onrender.com", "https://helenajbarros.github.io/qa-manager", "lixo"]) expect(looksLikeTestEnv(u)).toBe(false);
  });
});
