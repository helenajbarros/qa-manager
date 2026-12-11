import { translateRemoteMessage } from "../src/services/live-stream.service";

const cmds = (m: any) => {
  const r: any = translateRemoteMessage(m);
  return r.commands;
};

describe("translateRemoteMessage", () => {
  it("ignora lixo", () => {
    expect(translateRemoteMessage(null).kind).toBe("ignore");
    expect(translateRemoteMessage({ type: "xpto" }).kind).toBe("ignore");
  });
  it("Enter envia \\r", () => {
    const [c] = cmds({ type: "key", eventType: "keyDown", key: "Enter", code: "Enter" });
    expect(c.params.text).toBe("\r");
    expect(c.params.windowsVirtualKeyCode).toBe(13);
  });
  it("acentos e emoji entram via insertText", () => {
    const [c] = cmds({ type: "text", text: "ação ç ~ 😀" });
    expect(c.method).toBe("Input.insertText");
    expect(c.params.text).toBe("ação ç ~ 😀");
  });
  it("colar limita o tamanho", () => {
    const [c] = cmds({ type: "paste", text: "a".repeat(200000) });
    expect(c.params.text.length).toBe(100000);
  });
  it("atalhos usam commands do Chrome", () => {
    const c = cmds({ type: "shortcut", name: "selectAll" });
    expect(c[0].params.commands).toEqual(["selectAll"]);
    expect(c[0].params.modifiers).toBe(2);
    expect(translateRemoteMessage({ type: "shortcut", name: "rm -rf" }).kind).toBe("ignore");
  });
  it("copy e ping", () => {
    expect(translateRemoteMessage({ type: "copy", cut: true })).toEqual({ kind: "copy", cut: true });
    expect(translateRemoteMessage({ type: "ping", t: 5 })).toEqual({ kind: "ping", t: 5 });
  });
  it("mouse: botão direito, clique duplo, roda e limites", () => {
    const [c] = cmds({ type: "mouse", eventType: "mousePressed", x: 99999, y: -5, button: "right", clickCount: 9 });
    expect(c.params.button).toBe("right");
    expect(c.params.clickCount).toBe(3);
    expect(c.params.y).toBe(0);
    expect(c.params.x).toBe(3840);
    const [w] = cmds({ type: "mouse", eventType: "mouseWheel", x: 1, y: 1, deltaY: 99999 });
    expect(w.params.deltaY).toBe(3000);
  });
});
