import { extractTargets, bannerText } from "../src/services/failure-marker";

describe("marcação do erro no print", () => {
  it("acha o texto citado entre aspas", () => {
    const t = extractTargets('Resultado esperado não ocorreu: o texto “Dados da licença” não apareceu na tela.');
    expect(t).toContainEqual({ kind: "text", value: "Dados da licença" });
  });
  it("acha o alvo nos erros do Playwright (texto, papel e seletor)", () => {
    const m = "locator.click: Timeout 5000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Salvar' })\n  - waiting for getByText('Concluir inscrição')\n  - locator('#btn-enviar')";
    const t = extractTargets(m);
    expect(t).toContainEqual({ kind: "text", value: "Salvar" });
    expect(t).toContainEqual({ kind: "text", value: "Concluir inscrição" });
    expect(t).toContainEqual({ kind: "css", value: "#btn-enviar" });
  });
  it("sem alvo no texto, não inventa", () => {
    expect(extractTargets("Tempo limite de 120s excedido — o teste foi interrompido.")).toEqual([]);
    expect(extractTargets("")).toEqual([]);
  });
  it("não repete e limita a quantidade", () => {
    const m = Array.from({ length: 12 }, (_, i) => `“campo ${i}”`).join(" ") + " “campo 1”";
    const t = extractTargets(m);
    expect(t.length).toBeLessThanOrEqual(6);
    expect(new Set(t.map((x) => x.value.toLowerCase())).size).toBe(t.length);
  });
  it("faixa do topo: primeira linha útil e curta", () => {
    expect(bannerText("Resultado esperado não ocorreu: botão não abriu\n\nExpected: ok\nReceived: x")).toBe("Falhou: Resultado esperado não ocorreu: botão não abriu");
    expect(bannerText("")).toBe("Falhou: O teste falhou");
    expect(bannerText("x".repeat(400)).length).toBeLessThanOrEqual(160);
    expect(bannerText("Expected: ok\nReceived: no\nErro real aqui")).toBe("Falhou: Erro real aqui");
  });
});

import { JSDOM } from "jsdom";
import { drawMarks } from "../src/services/failure-marker";

describe("desenho da marcação (em DOM simulado)", () => {
  function setup(html: string) {
    const dom = new JSDOM(`<body>${html}</body>`);
    const w: any = dom.window;
    w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 10, top: 40, width: 120, height: 30, right: 130, bottom: 70, x: 10, y: 40 }; };
    const g: any = globalThis;
    const saved = { document: g.document, window: g.window, getComputedStyle: g.getComputedStyle };
    g.document = w.document; g.window = w; g.getComputedStyle = w.getComputedStyle.bind(w);
    return { doc: w.document as Document, restore: () => { g.document = saved.document; g.window = saved.window; g.getComputedStyle = saved.getComputedStyle; } };
  }
  it("marca o texto citado (no elemento mais interno) e põe a faixa do topo", () => {
    const { doc, restore } = setup('<div id="a"><p>Resultado <span id="alvo">NaN pontos</span></p></div><button>Salvar</button>');
    try {
      const n = drawMarks({ targets: [{ kind: "text", value: "NaN pontos" }], banner: "Falhou: valor quebrado" });
      expect(n).toBe(1);
      const marks = doc.querySelectorAll("[data-qa-mark]");
      expect(marks.length).toBe(2); // 1 caixa + 1 faixa
      expect(doc.body.textContent).toContain("Falhou: valor quebrado");
      expect(doc.body.textContent).toContain("1 ponto(s) marcado(s) em vermelho");
    } finally { restore(); }
  });
  it("sem elemento para marcar, ainda mostra a faixa com o motivo", () => {
    const { doc, restore } = setup("<p>nada aqui</p>");
    try {
      expect(drawMarks({ targets: [{ kind: "text", value: "inexistente" }, { kind: "css", value: "#nao-tem" }], banner: "Falhou: x" })).toBe(0);
      expect(doc.body.textContent).toContain("sem elemento para marcar");
    } finally { restore(); }
  });
  it("seletor inválido não quebra", () => {
    const { restore } = setup("<p>x</p>");
    try {
      expect(() => drawMarks({ targets: [{ kind: "css", value: "###" }], banner: "Falhou: y" })).not.toThrow();
    } finally { restore(); }
  });
});
