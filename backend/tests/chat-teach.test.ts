jest.mock("../src/config/db", () => ({ prisma: {} }));
import { parseTeaching } from "../src/services/chat-teach.service";
import { parseRule, checkRules } from "../src/services/rules-engine";

describe("chat de ensino (sem IA)", () => {
  it("entende regra, campo, tela pública, resumo e ajuda", () => {
    expect(parseTeaching("Regra: o desconto máximo é 10%")).toEqual({ type: "rule", text: "o desconto máximo é 10%" });
    expect(parseTeaching("lembre que pedido cancelado não pode ser editado")).toMatchObject({ type: "rule" });
    expect(parseTeaching("O campo CPF usa {{cpf_valido}}")).toEqual({ type: "field", name: "CPF", value: "{{cpf_valido}}" });
    expect(parseTeaching('o campo telefone usa "11999998888"')).toEqual({ type: "field", name: "telefone", value: "11999998888" });
    expect(parseTeaching("o campo e-mail não aceita teste@")).toEqual({ type: "field", name: "e-mail", value: "teste@", invalid: true });
    expect(parseTeaching("A tela /ajuda é pública")).toEqual({ type: "public", path: "/ajuda" });
    expect(parseTeaching("/sobre não precisa de login")).toEqual({ type: "public", path: "/sobre" });
    expect(parseTeaching("o que você aprendeu?")).toEqual({ type: "summary" });
    expect(parseTeaching("ajuda")).toEqual({ type: "help" });
  });
  it("frase solta de limite vira regra; conversa fiada não", () => {
    expect(parseTeaching("desconto máximo é 15%")).toMatchObject({ type: "rule" });
    expect(parseTeaching("bom dia, tudo bem?")).toBeNull();
  });
});

describe("regras de negócio sem IA", () => {
  it("lê limite máximo e mínimo", () => {
    expect(parseRule("o desconto máximo é 10%")).toMatchObject({ subject: "desconto", kind: "max", limit: 10, unit: "%" });
    expect(parseRule("taxa mínima de R$ 5,00")).toMatchObject({ subject: "taxa", kind: "min", limit: 5, unit: "R$" });
    expect(parseRule("o sistema é bonito")).toBeNull();
  });
  it("acusa a tela que passa do limite e não acusa a que respeita", () => {
    const rules = ["o desconto máximo é 10%", "taxa mínima de R$ 5,00"];
    const bad = checkRules("Resumo\nDesconto aplicado: 15%\nTaxa: R$ 7,50", rules);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ kind: "regra", severity: "alto" });
    expect(bad[0].message).toMatch(/15%/);
    expect(checkRules("Desconto aplicado: 8%\nTaxa: R$ 7,50", rules)).toEqual([]);
    const low = checkRules("Taxa: R$ 2,00", rules);
    expect(low[0].message).toMatch(/taxa/);
  });
});

describe("modelo local (compatível com OpenAI, ex.: Ollama)", () => {
  it("usa AI_BASE_URL quando não há chave da Anthropic", async () => {
    const { askClaudeJson } = await import("../src/services/ai-client");
    const real = global.fetch;
    const f = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: 'claro: ```json\n{"ok":true}\n```' } }] }) });
    global.fetch = f as any;
    delete process.env.ANTHROPIC_API_KEY;
    process.env.AI_BASE_URL = "http://localhost:11434/v1/";
    process.env.AI_MODEL = "llama3.1";
    const r = await askClaudeJson<{ ok: boolean }>("sys", "user");
    global.fetch = real;
    delete process.env.AI_BASE_URL;
    expect(r).toEqual({ ok: true });
    expect(f.mock.calls[0][0]).toBe("http://localhost:11434/v1/chat/completions");
    expect(JSON.parse(f.mock.calls[0][1].body).model).toBe("llama3.1");
  });
  it("sem nenhum modelo devolve null sem chamar a rede", async () => {
    const { askClaudeJson } = await import("../src/services/ai-client");
    const f = jest.fn();
    const real = global.fetch;
    global.fetch = f as any;
    expect(await askClaudeJson("s", "u")).toBeNull();
    global.fetch = real;
    expect(f).not.toHaveBeenCalled();
  });
});

describe("limpeza das regras digitadas", () => {
  it("tira o 'Regra:' do começo e reconhece pergunta", async () => {
    const { cleanRuleText, looksLikeQuestion } = await import("../src/services/robot-memory.service");
    expect(cleanRuleText("Regra: o desconto  máximo é 10%")).toBe("o desconto máximo é 10%");
    expect(cleanRuleText("lembre que pedido cancelado não edita")).toBe("pedido cancelado não edita");
    expect(looksLikeQuestion("o que voce aprendeu ?")).toBe(true);
    expect(looksLikeQuestion("qual é o limite")).toBe(true);
    expect(looksLikeQuestion("o desconto máximo é 10%")).toBe(false);
  });
  it("regra com o prefixo 'Regra:' ainda é entendida pelo conferidor", () => {
    expect(parseRule("Regra: o desconto máximo é 10%")).toMatchObject({ subject: "desconto", limit: 10 });
  });
});
