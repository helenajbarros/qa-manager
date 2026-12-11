jest.mock("../src/config/db", () => ({ prisma: {} }));
import { findSmells, smellScript } from "../src/services/screen-smells";
import { reviewScreens, proposeCases, rewriteSteps } from "../src/services/ai-insights.service";
import { compileCase } from "../src/services/case-compiler.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

describe("findSmells (sem IA)", () => {
  it("acha valores vazados e totais zerados", () => {
    const kinds = (t: string) => findSmells(t).map((s) => s.kind);
    expect(kinds("Olá, undefined! Bem-vindo")).toContain("undefined");
    expect(kinds("Preço: R$ NaN")).toContain("nan");
    expect(kinds("Pedido [object Object]")).toContain("object");
    expect(kinds("Criado em Invalid Date")).toContain("invalid-date");
    expect(kinds("Olá {{nome}}")).toContain("template");
    expect(kinds("ReservaÃ§Ã£o feita")).toContain("mojibake");
    expect(kinds("Camiseta R$ 59,90\nTotal: R$ 0,00")).toContain("total-zero");
  });
  it("texto normal não gera achados", () => {
    expect(findSmells("Bem-vindo, Maria. Seu pedido foi enviado em 10/10/2026. Total: R$ 59,90. Nulo é diferente de zero.")).toEqual([]);
    expect(findSmells("Total: R$ 0,00 (carrinho vazio)")).toEqual([]);
  });
  it("o teste de regressão gerado é válido e detecta o problema", () => {
    const script = smellScript("/carrinho");
    expect(validateAutomationScript(script)).toEqual({ ok: true, reasons: [] });
    expect(script).toContain("\\bNaN\\b");
  });
});

describe("IA opcional", () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; delete process.env.ANTHROPIC_API_KEY; });
  const mockAI = (json: unknown) => { global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ content: [{ type: "text", text: JSON.stringify(json) }] }) }) as any; };
  const kb = { menu: [{ label: "Clientes", path: "/clientes" }], pages: [{ path: "/clientes", title: "Clientes", fields: [{ selector: "#nome", name: "nome", label: "Nome completo", type: "text", visible: true } as any] }] };

  it("sem chave não chama nada", async () => {
    global.fetch = jest.fn() as any;
    expect(await reviewScreens([{ path: "/", title: "x", text: "a".repeat(100) }])).toEqual([]);
    expect(await proposeCases(kb as any, [])).toEqual([]);
    expect(await rewriteSteps([{ action: "x", expected: "" }], kb as any)).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it("revisão de tela filtra o formato", async () => {
    process.env.ANTHROPIC_API_KEY = "k";
    mockAI({ issues: [{ message: "Total não bate", evidence: "Total R$0", severity: "alto" }, { nope: 1 }] });
    const r = await reviewScreens([{ path: "/carrinho", title: "Carrinho", text: "x".repeat(100) }]);
    expect(r).toEqual([{ path: "/carrinho", issues: [{ message: "Total não bate", evidence: "Total R$0", severity: "alto" }] }]);
  });
  it("casos propostos entram no vocabulário e compilam", async () => {
    process.env.ANTHROPIC_API_KEY = "k";
    mockAI({ cases: [{ title: "Cadastrar cliente", steps: [{ action: "Acessar Clientes", expected: "" }, { action: "Preencher o campo Nome completo com 'Maria'", expected: "" }, { action: "Clicar em Salvar", expected: "Aparece 'Cliente salvo'" }] }] });
    const cases = await proposeCases(kb as any, []);
    expect(cases).toHaveLength(1);
    expect(compileCase(cases[0], kb as any, new Map(), "http://x").ok).toBe(true);
  });
  it("reescrita só vale se manter o número de passos", async () => {
    process.env.ANTHROPIC_API_KEY = "k";
    mockAI({ steps: [{ action: "Acessar Clientes", expected: "" }] });
    expect(await rewriteSteps([{ action: "Ir pro cadastro", expected: "" }, { action: "b", expected: "" }], kb as any)).toBeNull();
    const ok = await rewriteSteps([{ action: "Ir pro cadastro de gente", expected: "" }], kb as any);
    expect(ok?.[0].action).toBe("Acessar Clientes");
  });
});
