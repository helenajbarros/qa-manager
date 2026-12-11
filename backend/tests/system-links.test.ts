jest.mock("../src/services/ai-client", () => ({ askClaudeJson: jest.fn() }));
jest.mock("../src/services/ai-provider", () => ({ hasLLM: () => true }));
import { askClaudeJson } from "../src/services/ai-client";
import { sanitizeLinks, linksFromCases, buildSystemLinks } from "../src/services/system-links.service";
describe("ligar os pontos", () => {
  it("regras: criar vem antes de usar", () => {
    const l = linksFromCases([{ title: "Cadastrar startup válida" }, { title: "Membro — pré-cadastro exige startup associada" }]);
    expect(l.some((x) => /startup/i.test(x.from) && /pré-cadastro/.test(x.to))).toBe(true);
  });
  it("sanitiza a resposta da IA", () => {
    const out = sanitizeLinks({ links: [{ from: "Criar edital (Admin)", to: "Inscrever startup (Gestor)", why: "x" }, { from: "A", to: "a" }, { from: 1, to: 2 }] });
    expect(out).toHaveLength(1);
    expect(out[0].source).toBe("ia");
  });
  it("junta IA e regras sem repetir", async () => {
    (askClaudeJson as jest.Mock).mockResolvedValue({ links: [{ from: "Criar edital (Admin)", to: "Inscrição (Gestor)", why: "precisa de edital aberto" }] });
    const r = await buildSystemLinks({ cases: [{ title: "Cadastrar startup" }, { title: "Vincular startup" }], screens: [], menu: [], profiles: ["Admin", "Gestor"], rules: [] }, true);
    expect(r.source).toBe("ia+regras");
    expect(r.links.some((l) => l.source === "ia")).toBe(true);
  });
});
