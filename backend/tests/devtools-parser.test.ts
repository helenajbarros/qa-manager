import { parseDevToolsRecording } from "../src/services/devtools-recording-parser.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

const BASE = "https://qa.exemplo.com";

describe("parseDevToolsRecording", () => {
  const recording = {
    title: "Login",
    steps: [
      { type: "setViewport", width: 1280, height: 720 },
      { type: "navigate", url: `${BASE}/login`, assertedEvents: [{ type: "navigation", title: "Entrar" }] },
      { type: "click", selectors: [["aria/E-mail"], ["#email"]] },
      { type: "change", selectors: [["#email"]], value: "qa@teste.com" },
      { type: "change", selectors: [["#obs"]], value: "linha 1\nlinha 'dois'" },
      { type: "keyDown", key: "Enter" },
      { type: "keyUp", key: "Enter" },
    ],
  };

  it("gera script válido e seguro, com BASE_URL e verificação final", () => {
    const { steps, automationScript } = parseDevToolsRecording(JSON.stringify(recording), BASE);
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(automationScript).toContain('await page.goto(BASE_URL + "/login");');
    expect(automationScript).toContain('expect(await page.title()).toBe("Entrar");');
    expect(validateAutomationScript(automationScript).ok).toBe(true);
    // eslint-disable-next-line no-new-func
    expect(() => new Function("page", "expect", "BASE_URL", "stepShot", `return (async () => { ${automationScript}\n })();`)).not.toThrow();
  });

  it("converte Enter em page.keyboard.press", () => {
    const { automationScript } = parseDevToolsRecording(JSON.stringify(recording), BASE);
    expect(automationScript).toContain('await page.keyboard.press("Enter");');
  });

  it("JSON inválido devolve um passo de erro claro", () => {
    const { steps } = parseDevToolsRecording("isso não é json", BASE);
    expect(steps[0].action).toContain("JSON válido");
  });

  it("gravação sem passos devolve um passo de aviso", () => {
    const { steps } = parseDevToolsRecording(JSON.stringify({ steps: [] }), BASE);
    expect(steps[0].action).toContain("Gravação vazia");
  });
});
