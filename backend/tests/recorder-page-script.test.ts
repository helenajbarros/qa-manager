/**
 * Roda o script de captura (que normalmente vive dentro do Chrome) num DOM
 * simulado (jsdom), pra garantir que ele gera os seletores e as ações certas
 * sem precisar abrir um navegador de verdade.
 */
import { JSDOM } from "jsdom";
import { recorderPageScript } from "../src/services/recorder-page-script";
import type { RecordedAction } from "../src/services/recorder.service";

function setup(html: string) {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { runScripts: "outside-only", pretendToBeVisual: true });
  const actions: RecordedAction[] = [];
  (dom.window as any).__qaRecordAction = (a: RecordedAction) => actions.push(a);
  dom.window.eval(`(${recorderPageScript.toString()})()`);
  const $ = (sel: string) => dom.window.document.querySelector(sel) as any;
  const change = (el: any, value: string) => {
    el.value = value;
    el.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  };
  return { dom, actions, $, change };
}

describe("recorderPageScript — seletores", () => {
  it("prefere data-testid a qualquer outro atributo", () => {
    const { $, actions } = setup(`<button id="salvar" data-testid="btn-salvar" name="x">Salvar</button>`);
    $("button").click();
    expect(actions[0]).toMatchObject({ type: "click", selector: '[data-testid="btn-salvar"]', fragile: false });
  });

  it("usa id estável, mas ignora ids gerados automaticamente", () => {
    const { $, actions } = setup(`<input id="email" type="text"><input id=":r1:" name="outro" type="text">`);
    const email = $("#email");
    email.value = "a@b.com";
    email.dispatchEvent(new (email.ownerDocument.defaultView.Event)("change", { bubbles: true }));
    expect(actions[0].selector).toBe('[id="email"]');

    const auto = $('[name="outro"]');
    auto.value = "x";
    auto.dispatchEvent(new (auto.ownerDocument.defaultView.Event)("change", { bubbles: true }));
    expect(actions[1].selector).toBe('input[name="outro"]');
  });

  it("usa papel + nome para botões sem atributos úteis", () => {
    const { $, actions } = setup(`<button class="a">Criar projeto</button>`);
    $("button").click();
    expect(actions[0]).toMatchObject({ selector: 'role=button[name="Criar projeto"]', fragile: false });
  });

  it("clique em ícone dentro de botão grava o BOTÃO, não o ícone", () => {
    const { $, actions } = setup(`<button data-testid="menu"><span class="icone">☰</span></button>`);
    $(".icone").click();
    expect(actions).toHaveLength(1);
    expect(actions[0].selector).toBe('[data-testid="menu"]');
  });

  it("marca como frágil quando só dá pra usar texto ou caminho CSS", () => {
    const { $, actions } = setup(`<div class="card"><span>Detalhes</span></div>`);
    $("span").click();
    expect(actions[0].fragile).toBe(true);
    expect(actions[0].selector).toBe('text="Detalhes"');
  });

  it("escapa aspas nos valores dos atributos", () => {
    const { $, actions } = setup(`<button data-testid='diz "oi"'>ok</button>`);
    $("button").click();
    expect(actions[0].selector).toBe('[data-testid="diz \\"oi\\""]');
  });
});

describe("recorderPageScript — ações", () => {
  it("grava preenchimento, marca senha como secreta e evita duplicar", () => {
    const { $, actions, change } = setup(`<input name="email" type="email"><input name="senha" type="password">`);
    change($('[name="email"]'), "qa@teste.com");
    change($('[name="email"]'), "qa@teste.com"); // mesmo valor — ignorado
    change($('[name="senha"]'), "segredo");
    expect(actions).toHaveLength(2);
    expect(actions[0]).toMatchObject({ type: "fill", value: "qa@teste.com", secret: false });
    expect(actions[1]).toMatchObject({ type: "fill", value: "segredo", secret: true });
  });

  it("não grava clique em campo de texto (o preenchimento já cobre)", () => {
    const { $, actions } = setup(`<input name="busca" type="text"><textarea name="obs"></textarea>`);
    $('[name="busca"]').click();
    $('[name="obs"]').click();
    expect(actions).toHaveLength(0);
  });

  it("grava seleção de <select> com o texto da opção", () => {
    const { $, actions, change } = setup(
      `<select name="pais"><option value="">-</option><option value="BR">Brasil</option></select>`
    );
    const select = $("select");
    select.selectedIndex = 1;
    change(select, "BR");
    expect(actions[0]).toMatchObject({ type: "select", value: "BR", optionLabel: "Brasil" });
  });

  it("grava checkbox marcado/desmarcado sem duplicar o clique", () => {
    const { $, actions } = setup(`<label><input type="checkbox" name="termos"> Aceito</label>`);
    $("input").click();
    $("input").click();
    const checks = actions.filter((a) => a.type === "check");
    expect(checks.map((a) => a.value)).toEqual(["true", "false"]);
    expect(actions.some((a) => a.type === "click")).toBe(false);
  });

  it("Enter num campo grava o preenchimento pendente ANTES do Enter", () => {
    const { dom, $, actions } = setup(`<input name="busca" type="text">`);
    const input = $('[name="busca"]');
    input.value = "bug crítico";
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(actions.map((a) => a.type)).toEqual(["fill", "press"]);
    expect(actions[0].value).toBe("bug crítico");
    expect(actions[1].value).toBe("Enter");
  });

  it("só instala uma vez por página", () => {
    const { dom, $, actions } = setup(`<button data-testid="x">x</button>`);
    dom.window.eval(`(${recorderPageScript.toString()})()`);
    $("button").click();
    expect(actions).toHaveLength(1);
  });
});
