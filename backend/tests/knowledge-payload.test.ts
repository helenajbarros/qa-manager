import { buildKnowledgePayloads, MAX_PAYLOAD } from "../src/services/knowledge-payload";
import type { KnowledgeData } from "../src/services/knowledge-doc.service";

const base = (over: Partial<KnowledgeData> = {}): KnowledgeData => ({
  project: { name: "PTHI", baseUrl: "https://hom.pthi.example" },
  rules: [], publicPaths: [], ignored: [], fields: [], cases: [], docs: [], generatedAt: new Date("2026-12-11"), ...over,
});

describe("entendimento do robô para o QA Manager", () => {
  it("sem nada aprendido não gera texto (só a URL do sistema não conta)", () => {
    expect(buildKnowledgePayloads(base())).toEqual([]);
  });

  it("gera o texto de entendimento com regras, campos, telas públicas e falsos alarmes", () => {
    const r = buildKnowledgePayloads(base({
      rules: ["Edital encerrado não aceita inscrição"],
      fields: [{ key: "cpf", type: "cpf", valid: ["529.982.247-25"], invalid: ["111"] }],
      publicPaths: ["/editais"],
      ignored: ["Texto 'Carregando' no rodapé"],
    }));
    expect(r).toHaveLength(1);
    expect(r[0].title).toBe("Entendimento do robô — PTHI");
    for (const t of ["Edital encerrado não aceita inscrição", "cpf (cpf)", "/editais", "FALSO ALARME", "https://hom.pthi.example"]) expect(r[0].content).toContain(t);
  });

  it("casos de teste vão em um texto separado, com módulo e passos", () => {
    const r = buildKnowledgePayloads(base({ cases: [{ title: "Cancelar inscrição", module: "Editais", steps: [{ action: "Clicar em Cancelar", expected: "Inscrição removida" }] }] }));
    expect(r).toHaveLength(1);
    expect(r[0].title).toBe("Casos de teste do robô — PTHI");
    expect(r[0].content).toContain("[Editais] Cancelar inscrição");
    expect(r[0].content).toContain("1. Clicar em Cancelar → esperado: Inscrição removida");
  });

  it("respeita o limite do QA Manager e avisa quando algo não coube", () => {
    const cases = Array.from({ length: 3000 }, (_, i) => ({ title: `Caso ${i} com um título razoavelmente comprido`, module: "Geral", steps: [{ action: "Abrir a tela", expected: "Carrega" }] }));
    const r = buildKnowledgePayloads(base({ cases }));
    expect(r[0].content.length).toBeLessThanOrEqual(MAX_PAYLOAD);
    expect(r[0].content).toMatch(/não couberam/);
    expect(r[0].title.length).toBeLessThanOrEqual(120);
  });

  it("título fixo: reenviar substitui, não duplica; nome muito longo é cortado", () => {
    const k = base({ project: { name: "X".repeat(300) }, rules: ["regra"] });
    const a = buildKnowledgePayloads(k)[0].title, b = buildKnowledgePayloads(k)[0].title;
    expect(a).toBe(b);
    expect(a.length).toBeLessThanOrEqual(120);
  });

  const run = {
    at: "2026-12-10T12:00:00Z", pagesFound: 12, totalTests: 40, passed: 34, failed: 6,
    failedTests: [{ title: "Tela /usuarios — clicar em \"Filtros\" sem erros", module: "Usuários" }],
    map: { pages: [{ path: "/editais", title: "Editais", fields: ["busca", "status"] }], menu: ["Editais → /editais"] },
  };

  it("inclui o mapa de telas e a última rodada quando existem", () => {
    const r = buildKnowledgePayloads(base(), run);
    const titles = r.map((x) => x.title);
    expect(titles).toContain("Mapa de telas do robô — PTHI");
    expect(titles).toContain("Última rodada do robô — PTHI");
    const map = r.find((x) => x.title.startsWith("Mapa"))!.content;
    expect(map).toContain("/editais — Editais | campos: busca, status");
    expect(map).toContain("Editais → /editais");
    const last = r.find((x) => x.title.startsWith("Última"))!.content;
    expect(last).toContain("40 teste(s), 34 passaram (85%), 6 falharam (15%)");
    expect(last).toContain("[Usuários] Tela /usuarios");
  });

  it("só a rodada, sem mapa, também funciona; rodada vazia não gera texto", () => {
    expect(buildKnowledgePayloads(base(), { ...run, map: null }).map((x) => x.title)).toEqual(["Última rodada do robô — PTHI"]);
    expect(buildKnowledgePayloads(base(), { ...run, totalTests: 0, map: null })).toEqual([]);
  });

  it("não manda mensagem de erro nem URL da falha, só título e módulo", () => {
    const r = buildKnowledgePayloads(base(), { ...run, failedTests: [{ title: "T", module: "M", error: "HTTP 500 em https://api-staging.x/y" } as any] });
    expect(JSON.stringify(r)).not.toContain("api-staging");
  });
});
