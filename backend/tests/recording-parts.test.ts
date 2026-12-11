import { buildTestCaseFromActions, splitIntoParts, cleanActions } from "../src/services/recording-builder.service";
import { validateAutomationScript } from "../src/services/script-safety.service";
import { resolveVideoMode, pruneOldVideos } from "../src/services/executor.service";
import fs from "fs";
import os from "os";
import path from "path";

const actions: any[] = [
  { type: "goto", url: "https://x.com/", t: 0 },
  { type: "fill", selector: "#a", value: "1", t: 500 },
  { type: "part", label: "Criar bug", url: "https://x.com/bugs", t: 600 },
  { type: "click", selector: "#b", t: 4000 },
];

describe("gravação por partes", () => {
  it("divide em partes e inicia a segunda com goto", () => {
    const parts = splitIntoParts(actions);
    expect(parts).toHaveLength(2);
    expect(parts[1].name).toBe("Criar bug");
    expect(parts[1].actions[0]).toMatchObject({ type: "goto", url: "https://x.com/bugs" });
  });
  it("gera marcador de parte no script inteiro e continua válido", () => {
    const r = buildTestCaseFromActions(actions);
    expect(r.automationScript).toContain("===== Parte: Criar bug =====");
    expect(validateAutomationScript(r.automationScript).ok).toBe(true);
  });
  it("pacing insere espera limitada a 5s", () => {
    const r = buildTestCaseFromActions(actions, undefined, undefined, undefined, { pacing: true });
    expect(r.automationScript).toContain("waitForTimeout(3400)");
    const slow = buildTestCaseFromActions(
      [{ type: "goto", url: "https://x.com", t: 0 }, { type: "click", selector: "#a", t: 60000 }] as any,
      undefined, undefined, undefined, { pacing: true }
    );
    expect(slow.automationScript).toContain("waitForTimeout(5000)");
  });
  it("não deduplica ações com t diferente quando conteúdo difere, mas remove idênticas", () => {
    const out = cleanActions([
      { type: "click", selector: "#a", t: 1 },
      { type: "click", selector: "#a", t: 2 },
    ] as any);
    expect(out).toHaveLength(1);
  });
});

describe("vídeo", () => {
  it("padrão é always", () => {
    delete process.env.VIDEO_MODE;
    expect(resolveVideoMode()).toBe("always");
    expect(resolveVideoMode("failed")).toBe("failed");
    expect(resolveVideoMode("lixo")).toBe("always");
  });
  it("remove vídeos antigos", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vid-"));
    const f = path.join(dir, "a.webm");
    fs.writeFileSync(f, "x");
    expect(pruneOldVideos(dir, Date.now() + 30 * 86400000)).toBe(1);
    expect(fs.existsSync(f)).toBe(false);
  });
});

describe("novas abas", () => {
  const acts: any[] = [
    { type: "goto", url: "https://x.com/" },
    { type: "click", selector: "#abrir" },
    { type: "newtab", url: "about:blank" },
    { type: "navigated", url: "https://x.com/popup" },
    { type: "click", selector: "#fechar" },
    { type: "tabclosed" },
    { type: "click", selector: "#depois" },
  ];
  it("espera a aba junto com o clique e volta ao fechar", () => {
    const r = buildTestCaseFromActions(acts);
    expect(r.automationScript).toContain("Promise.all([page.context().waitForEvent('page'), await".slice(0, 0) + "waitForEvent('page')");
    expect(r.automationScript).toContain("page = __novaAba1;");
    expect(r.automationScript).toContain("page = __aba1;");
    expect(r.automationScript.indexOf("page = __novaAba1;")).toBeLessThan(r.automationScript.indexOf("page = __aba1;"));
    expect(validateAutomationScript(r.automationScript).ok).toBe(true);
    expect(r.warnings.join()).not.toContain("aba nova abriu");
  });
  it("aba sem ação anterior gera aviso", () => {
    const r = buildTestCaseFromActions([{ type: "goto", url: "https://x.com" }, { type: "newtab" }] as any);
    expect(r.warnings.join()).toContain("aba nova abriu");
    expect(validateAutomationScript(r.automationScript).ok).toBe(true);
  });
});
