import { jest } from "@jest/globals";
jest.mock("../src/config/db", () => ({ prisma: {} }));
import { normalizeMatrix, screenMatches, screensToProbe, evaluateProfile, ProfilePerm } from "../src/services/permissions.service";

const decl = (p: Partial<ProfilePerm>): ProfilePerm => ({ access: [], deny: [], create: [], edit: [], remove: [], ...p });
const obs = (path: string, o: Partial<{ state: any; create: boolean; edit: boolean; remove: boolean }> = {}) => ({ path, state: "aberta" as const, create: false, edit: false, remove: false, ...o });

describe("matriz de permissões", () => {
  it("normaliza texto livre e descarta perfil vazio", () => {
    const m = normalizeMatrix({ gestor: { access: "/startups\n/editais, /eventos", remove: "" }, vazio: {} });
    expect(m.gestor.access).toEqual(["/startups", "/editais", "/eventos"]);
    expect(m.vazio).toBeUndefined();
  });
  it("casa endereços e nomes", () => {
    expect(screenMatches("/startups", "/startups/12")).toBe(true);
    expect(screenMatches("/startups", "/startupsx")).toBe(false);
    expect(screenMatches("Editais", "/editais")).toBe(true);
  });
  it("telas a conferir: endereços + nomes conhecidos", () => {
    expect(screensToProbe(decl({ access: ["/a", "Eventos"], deny: ["/b"] }), ["/eventos", "/x"]).sort()).toEqual(["/a", "/b", "/eventos"]);
  });
  it("tela proibida que abre = alto", () => {
    const f = evaluateProfile("gestor", decl({ deny: ["/usuarios"] }), [obs("/usuarios")]);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: "alto", kind: "acesso-indevido" });
  });
  it("tela permitida que não abre = médio", () => {
    const f = evaluateProfile("gestor", decl({ access: ["/editais"] }), [obs("/editais", { state: "negada" })]);
    expect(f[0]).toMatchObject({ kind: "acesso-negado", severity: "médio" });
    expect(f[0].message).toContain("negou o acesso");
  });
  it("botão que não devia existir e botão que faltou", () => {
    const f = evaluateProfile("gestor", decl({ access: ["/startups"], create: ["/startups"] }), [obs("/startups", { remove: true, create: false })]);
    const kinds = f.map((x) => `${x.kind}:${x.severity}`).sort();
    expect(kinds).toEqual(["acao-ausente:médio", "acao-indevida:alto"]);
  });
  it("tudo conforme = sem achados", () => {
    expect(evaluateProfile("admin", decl({ access: ["/startups"], create: ["/startups"], edit: ["/startups"], remove: ["/startups"] }), [obs("/startups", { create: true, edit: true, remove: true })])).toEqual([]);
  });
});
