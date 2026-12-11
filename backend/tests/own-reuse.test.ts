jest.mock("../src/config/db", () => ({ prisma: {} }));
import { ownItemFor, generateForPage } from "../src/services/autopilot-generator.service";

describe("reaproveitar item do robô", () => {
  const own = [{ url: "https://x.com/startups", text: "QA-AUTO Startup A" }];
  it("liga o formulário à lista do item", () => {
    expect(ownItemFor("https://x.com/startups/novo", own)?.text).toBe("QA-AUTO Startup A");
    expect(ownItemFor("https://x.com/startups", own)?.text).toBe("QA-AUTO Startup A");
    expect(ownItemFor("https://x.com/editais/novo", own)).toBeNull();
    expect(ownItemFor("https://x.com/startups/novo", [])).toBeNull();
  });
  it("o teste de cadastro preenche mas não envia quando já existe item do robô", () => {
    const page: any = { url: "https://x.com/startups/novo", title: "Nova startup", forms: [{ index: 0, submitSelector: "button[type=submit]", fields: [{ tag: "input", type: "text", name: "nome", id: "nome", label: "Nome", selector: "#nome", visible: true, required: true }] }], links: [], buttons: [], tables: [], headings: [] };
    const mk = (ownItems?: any[]) => { const reusedOwn: string[] = []; const ctx: any = { baseUrl: "https://x.com", rules: new Map(), submitForms: true, ownItems, reusedOwn }; return { t: generateForPage(page, ctx).find((x) => x.key.endsWith(":valid")), reusedOwn }; };
    const withOwn = mk(own);
    expect(withOwn.t!.script).not.toContain(".click()");
    expect(withOwn.t!.steps.some((s) => /Não enviar/.test(s.action))).toBe(true);
    expect(withOwn.reusedOwn.length).toBe(1);
    const without = mk([]);
    expect(without.t!.script).toContain(".click()");
  });
});
