jest.mock("../src/config/db", () => ({ prisma: {} }));
import { buildMap, diffMaps, hasNovelties } from "../src/services/system-map";

const pg = (path: string, extra: any = {}) => ({ url: "http://x.com" + path, title: path, consoleErrors: [], httpErrors: [], apiErrors: [], formsFound: 0, linksFound: 0, formInteractions: [], ...extra });
const field = (name: string) => ({ selector: `[name="${name}"]`, tag: "input", type: "text", name, id: "", label: "", placeholder: "", ariaLabel: "", required: false, visible: true });

describe("mapa do sistema", () => {
  const m1 = buildMap(
    [pg("/", { interactions: [{ label: "Clientes", kind: "nav", urlAfter: "http://x.com/clientes", apiErrors: [], consoleErrors: [], selector: "x" }] }), pg("/clientes", { forms: [{ index: 0, hasPassword: false, fields: [field("nome")] }] })],
    "http://x.com"
  );
  it("guarda telas, campos e navegação do menu", () => {
    expect(m1.pages.map((p) => p.path)).toEqual(["/", "/clientes"]);
    expect(m1.pages[1].fields).toEqual(["nome"]);
    expect(m1.menu).toEqual(["Clientes → /clientes"]);
  });
  it("primeira rodada não tem novidade para comparar", () => {
    expect(diffMaps(undefined, m1)).toBeNull();
    expect(hasNovelties(null)).toBe(false);
  });
  it("detecta tela nova, item de menu novo, campo novo e o que sumiu", () => {
    const m2 = buildMap(
      [
        pg("/", { interactions: [{ label: "Clientes", kind: "nav", urlAfter: "http://x.com/clientes", apiErrors: [], consoleErrors: [], selector: "x" }, { label: "Relatórios", kind: "nav", urlAfter: "http://x.com/relatorios", apiErrors: [], consoleErrors: [], selector: "y" }] }),
        pg("/clientes", { forms: [{ index: 0, hasPassword: false, fields: [field("nome"), field("cpf")] }] }),
        pg("/relatorios"),
      ],
      "http://x.com"
    );
    const n = diffMaps(m1, m2)!;
    expect(n.newPages).toEqual(["/relatorios"]);
    expect(n.newMenu).toEqual(["Relatórios → /relatorios"]);
    expect(n.newFields).toEqual([{ page: "/clientes", field: "cpf" }]);
    expect(hasNovelties(n)).toBe(true);
    const back = diffMaps(m2, m1)!;
    expect(back.removedPages).toEqual(["/relatorios"]);
    expect(back.removedMenu).toEqual(["Relatórios → /relatorios"]);
  });
  it("sem mudança = sem novidade", () => expect(hasNovelties(diffMaps(m1, m1))).toBe(false));
});
