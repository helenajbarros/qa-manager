jest.mock("../src/config/db", () => ({ prisma: {} }));
import { collectMeasure, decodeBase64Json, sanitizeUrl, measureSection, captureCall, MeasureCall } from "../src/services/screen-measure";
import { buildInvestigationNote } from "../src/services/investigation-note";
import { bugDescription } from "../src/services/bug-writer";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// reproduz o exemplo do guia: o evento troca de 1842 para 1824 ao sair da ART
const config = {
  breadcrumbs: [
    { passo: 18, descricao: "ART e responsável técnico", uri: `/solicitacao/${b64({ is_fluxo_legado: false, eventos: [1842] })}` },
    { passo: 5, descricao: "Envio de documentos", uri: `/solicitacao/${b64({ is_fluxo_legado: false, eventos: [1824] })}` },
    { passo: 6, descricao: "Protocolar", uri: `/solicitacao/${b64({ is_fluxo_legado: false, eventos: [1824] })}` },
    { passo: 7, descricao: "Sem endereço" },
  ],
};
const calls: MeasureCall[] = [
  { method: "GET", url: "https://app.test/api/config", status: 200, body: JSON.stringify(config) },
  { method: "GET", url: "https://app.test/api/alvara?cnpj=12345678000199&token=abc", status: 200, body: "{}" },
];

describe("medições da tela", () => {
  it("decodifica base64 e base64url; ignora o que não é JSON", () => {
    expect(decodeBase64Json(b64({ a: 1 }))).toEqual({ a: 1 });
    expect(decodeBase64Json(b64url({ nome: "açaí" }))).toEqual({ nome: "açaí" });
    expect(decodeBase64Json("eyJnaWNhbyI")).toBeNull();
    expect(decodeBase64Json("texto qualquer")).toBeNull();
    expect(decodeBase64Json(b64([1, 2]))).toBeNull(); // só objeto
  });

  it("acha o ponto onde o valor muda entre os passos (caso do guia)", () => {
    const m = collectMeasure(calls)!;
    expect(m.decoded).toHaveLength(3);
    expect(m.decoded[0]).toMatchObject({ label: "18 - ART e responsável técnico", where: "breadcrumbs[0].uri", fields: { is_fluxo_legado: "false", eventos: "1842" } });
    expect(m.changes).toEqual([expect.objectContaining({ key: "eventos", from: "1842", to: "1824", fromLabel: "18 - ART e responsável técnico", toLabel: "5 - Envio de documentos" })]);
  });

  it("mascara segredo e CPF/CNPJ na query e não guarda corpo", () => {
    const m = collectMeasure(calls)!;
    const alvara = m.calls.find((c) => c.path.includes("alvara"))!;
    expect(alvara.path).not.toContain("12345678000199");
    expect(alvara.path).not.toContain("abc");
    expect(JSON.stringify(m)).not.toContain("body");
    expect(sanitizeUrl("https://x.test/a?senha=1&ok=2")).toContain("senha=***");
    expect(sanitizeUrl("https://x.test/a?senha=1&ok=2")).toContain("ok=2");
  });

  it("mascara campo sensível dentro do parâmetro decodificado", () => {
    const m = collectMeasure([{ method: "GET", url: "https://a.test/x", status: 200, body: JSON.stringify({ uri: `/p/${b64({ cpf: "11122233344", orgao: 7 })}` }) }])!;
    expect(m.decoded[0].fields).toEqual({ cpf: "***", orgao: "7" });
  });

  it("acha base64 no próprio endereço", () => {
    const m = collectMeasure([{ method: "GET", url: `https://a.test/next/${b64({ passo: 3 })}`, status: 200 }])!;
    expect(m.decoded[0]).toMatchObject({ where: "url", fields: { passo: "3" } });
  });

  it("sem chamadas nem JSON válido não quebra", () => {
    expect(collectMeasure([])).toBeNull();
    expect(collectMeasure(undefined)).toBeNull();
    const m = collectMeasure([{ method: "GET", url: "https://a.test/x", status: 200, body: "<html>não é json" }])!;
    expect(m.decoded).toEqual([]);
    expect(measureSection(m)).toBeNull();
  });

  it("a seção do bug só aparece com parâmetros decodificados e mostra a mudança", () => {
    const sec = measureSection(collectMeasure(calls))!;
    expect(sec).toContain("MEDIÇÕES DA TELA");
    expect(sec).toContain("eventos: 1842 → 1824");
    const desc = bugDescription({ testTitle: "Protocolar", severity: "MAJOR", priority: "HIGH", errorMessage: "x", measure: collectMeasure(calls) } as any);
    expect(desc).toContain("MEDIÇÕES DA TELA");
    const semMedicao = bugDescription({ testTitle: "Protocolar", severity: "MAJOR", priority: "HIGH", errorMessage: "x" } as any);
    expect(semMedicao).not.toContain("MEDIÇÕES DA TELA");
  });

  it("captureCall só guarda fetch/XHR bem-sucedido e lê JSON", async () => {
    const res = (rt: string, status: number, type = "application/json") => ({
      status: () => status, url: () => "https://a.test/api/x?token=zzz", request: () => ({ method: () => "GET", resourceType: () => rt }),
      headers: () => ({ "content-type": type }), text: async () => '{"ok":1}',
    });
    expect(await captureCall(res("script", 200))).toBeNull();
    expect(await captureCall(res("fetch", 500))).toBeNull();
    const c = (await captureCall(res("xhr", 200)))!;
    expect(c.body).toBe('{"ok":1}');
    expect(c.url).toContain("token=***");
    expect((await captureCall(res("fetch", 200, "text/html")))!.body).toBeUndefined();
  });
});

describe("serve para qualquer sistema (exemplo sem relação com o caso do guia)", () => {
  // loja online: etapas do checkout; o plano muda sem motivo da etapa 2 para a 3
  const checkout = {
    stages: [
      { step: 1, title: "Carrinho", next: `/checkout/${b64({ plano: "basico", valor: 10, cupom: "NATAL" })}` },
      { step: 2, title: "Entrega", next: `/checkout/${b64({ plano: "basico", valor: 10, cupom: "NATAL" })}` },
      { step: 3, title: "Pagamento", next: `/checkout/${b64({ plano: "premium", valor: 10, cupom: "NATAL" })}` },
    ],
  };
  const m = collectMeasure([{ method: "POST", url: "https://loja.test/v2/carrinho", status: 200, body: JSON.stringify(checkout) }])!;

  it("acha o que muda entre etapas, com outros nomes de campo", () => {
    expect(m.decoded.map((d) => d.label)).toEqual(["1 - Carrinho", "2 - Entrega", "3 - Pagamento"]);
    expect(m.changes).toEqual([expect.objectContaining({ key: "plano", from: "basico", to: "premium", fromLabel: "2 - Entrega", toLabel: "3 - Pagamento" })]);
  });

  it("a nota não traz nada do outro exemplo", () => {
    const md = buildInvestigationNote({ bug: { id: "1", title: "Pagamento mostra plano errado" }, measure: m });
    expect(md).toContain("| 3 - Pagamento | premium | 10 | NATAL |");
    expect(md).toContain("`plano`: basico → premium");
    expect(md).not.toMatch(/eventos|fluxo_legado|sigfacil|workflow|breadcrumbs|mantis|alvar/i);
  });

  it("dados sem nenhum parâmetro em base64 também geram nota coerente", () => {
    const so = collectMeasure([{ method: "GET", url: "https://x.test/api/lista", status: 200, body: JSON.stringify({ itens: [1, 2] }) }])!;
    const md = buildInvestigationNote({ bug: { id: "2", title: "Lista vazia" }, measure: so });
    expect(md).toContain("GET /api/lista → 200");
    expect(md).toContain("não encontrou parâmetros em base64");
  });
});

describe("nota de investigação (neutra)", () => {
  const bug = { id: "abcdef123456", title: "[Protocolar] não mostra Dados da licença", actualResult: "Aparece propriedade rural", environment: "https://hom.test" };

  it("monta o rascunho com tabela, método, mudança e checklist; não cita nenhum sistema de chamados", () => {
    const md = buildInvestigationNote({ bug, testTitle: "Fluxo curto", measure: collectMeasure(calls), now: new Date("2026-11-27T12:00:00Z") });
    expect(md).toContain("# Nota de investigação — [Protocolar]");
    expect(md).toContain("| Item | is_fluxo_legado | eventos |");
    expect(md).toContain("| 18 - ART e responsável técnico | false | 1842 |");
    expect(md).toContain("`eventos`: 1842 → 1824");
    expect(md).toContain("GET /api/config → 200");
    expect(md).toContain("breadcrumbs[].uri");
    expect(md).toContain("O robô não consulta banco");
    expect(md).not.toMatch(/select |sigfacil|workflow\./i); // nada de consulta específica de um sistema
    expect(md).toContain("- [ ] Print do Console");
    expect(md).not.toMatch(/mantis|jira|clickup/i);
    expect(md).not.toContain("12345678000199");
  });

  it("sem medição ainda gera um rascunho útil, sem consultas de modelo", () => {
    const md = buildInvestigationNote({ bug, measure: null });
    expect(md).toContain("Nenhuma chamada de dados foi registrada");
    expect(md).toContain("<preencher>");
    expect(md).not.toMatch(/select |sigfacil|workflow\./i);
  });
});

import { buildBugReportMarkdown, buildBugReportCsv, networkSummary } from "../src/services/bug-report.service";

describe("report dos bugs com rede", () => {
  const bug: any = {
    title: "[Protocolar] sem Dados da licença", severity: "MAJOR", priority: "HIGH", status: "OPEN", description: "desc", evidenceUrls: [], createdAt: new Date("2026-11-27T12:00:00Z"),
    executionId: "abcdef12-0000-0000-0000-000000000000",
    investigationData: {
      networkErrors: [{ method: "GET", url: "https://a.test/api/x?token=segredo&ok=1", status: 500 }],
      measure: {
        calls: [{ method: "GET", path: "/api/config", status: 200 }],
        decoded: [{ where: "steps[0].uri", label: "1 - Início", fields: { plano: "basico" } }],
        changes: [{ key: "plano", from: "basico", to: "premium", fromLabel: "1 - Início", toLabel: "2 - Fim" }],
      },
    },
  };

  it("entra no relatório em Markdown (PDF/Word), sem segredo e sem corpo de resposta", () => {
    const md = buildBugReportMarkdown("Proj", [bug]);
    expect(md).toContain("### Rede (o que a tela recebeu)");
    expect(md).toContain("GET /api/x?ok=1&token=*** → HTTP 500".replace("?ok=1&token=***", "?token=***&ok=1"));
    expect(md).toContain("plano: basico → premium");
    expect(md).toContain("1 - Início: plano=basico");
    expect(md).toContain("execução abcdef12");
    expect(md).not.toContain("segredo");
  });

  it("entra no CSV em duas colunas", () => {
    const csv = buildBugReportCsv([bug]);
    expect(csv).toContain('"Chamadas com erro","Mudanças entre passos"');
    expect(csv).toContain("HTTP 500");
    expect(csv).toContain("plano: basico → premium");
  });

  it("bug sem dados de rede sai igual a antes (sem a seção)", () => {
    const sem = { ...bug, investigationData: { videoUrl: "/uploads/v.webm" }, executionId: null };
    expect(networkSummary(sem)).toBeNull();
    expect(buildBugReportMarkdown("Proj", [sem])).not.toContain("### Rede");
    expect(buildBugReportMarkdown("Proj", [{ ...sem, investigationData: null }])).not.toContain("### Rede");
  });
});

describe("evidências no relatório Markdown", () => {
  const base: any = { title: "Bug X", severity: "MAJOR", priority: "HIGH", status: "OPEN", description: "d", createdAt: new Date("2026-11-27T12:00:00Z"), investigationData: null };
  it("link do Drive e HAR viram link comum; imagem de verdade continua embutida", () => {
    const md = buildBugReportMarkdown("Proj", [{ ...base, evidenceUrls: ["https://drive.google.com/file/d/abc/view", "https://drive.google.com/file/d/def/view", "/uploads/shot.png", "/uploads/har/1-2.har"] }]);
    expect(md).toContain("- [Evidência 1 — Bug X](https://drive.google.com/file/d/abc/view)");
    expect(md).not.toContain("![Evidência 1");
    expect(md).toContain("![Evidência 3 — Bug X](/uploads/shot.png)");
    expect(md).toContain("- [Evidência 4 (HAR) — Bug X](/uploads/har/1-2.har)");
  });
});
