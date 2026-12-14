import { generateForPage, generateLoginTests } from "../src/services/autopilot-generator.service";
import { buildTestCaseFromActions } from "../src/services/recording-builder.service";
import type { ExportInput } from "../src/services/export";

const field = (o: any) => ({ tag: "input", type: "text", name: "", id: "", label: "", placeholder: "", ariaLabel: "", required: false, visible: true, ...o });
const ctx = { baseUrl: "https://app.test", rules: new Map(), submitForms: true, profile: "admin", accessibility: true, performance: true, perfBudgetMs: 4000 };
const page: any = {
  url: "https://app.test/cadastro", title: "Cadastro", consoleErrors: [], httpErrors: [], formsFound: 1, linksFound: 0, formInteractions: [],
  forms: [{ index: 0, hasPassword: false, submitSelector: '[id="ok"]', fields: [field({ selector: '[name="cpf"]', name: "cpf", required: true }), field({ selector: '[name="email"]', name: "email", type: "email" }), ...["rg", "cnh", "titulo_eleitor", "pis", "cartao", "placa", "renavam", "cep", "endereco", "cidade", "estado", "celular"].map((n) => field({ selector: `[name="${n}"]`, name: n }))] }],
};
const loginForms: any = [{ index: 0, hasPassword: true, submitSelector: '[id="go"]', fields: [field({ selector: '[name="u"]', name: "u" }), field({ selector: '[name="p"]', name: "p", type: "password" })] }];

export function sampleInput(withTabs = true): ExportInput {
  const gen = [...generateLoginTests("https://app.test/login", loginForms, ctx), ...generateForPage(page, ctx), ...generateForPage({ ...page, url: "https://app.test/", forms: [] }, ctx)];
  const cases: any[] = gen.map((t, i) => ({ title: t.title, module: t.module, script: t.script, tags: t.tags, lastStatus: i === 3 ? "FAILED" : "PASSED", lastError: i === 3 ? "elemento não encontrado" : null }));
  const rec = buildTestCaseFromActions(
    [
      { type: "goto", url: "https://app.test/", t: 0 },
      { type: "click", selector: 'role=link[name="Cadastro"]', t: 100 },
      { type: "navigated", url: "https://app.test/cadastro", t: 200 },
      { type: "fill", selector: '[name="email"]', value: "a@b.com", t: 300 },
      { type: "select", selector: "#uf", value: "SP", t: 350 },
      { type: "check", selector: "#aceito", value: "true", t: 380 },
      { type: "press", selector: '[name="email"]', value: "Enter", t: 400 },
      ...(withTabs ? [{ type: "click", selector: 'text="Ajuda"', t: 500 }, { type: "newtab", url: "https://app.test/ajuda", t: 520 }] : []),
    ] as any,
    "https://app.test", "Ajuda", "https://app.test/ajuda"
  );
  cases.push({ title: "Fluxo gravado: cadastro", module: "Cadastro", script: rec.automationScript, tags: ["gravado", "auto-login"], lastStatus: "PASSED" });
  return {
    projectName: "Meu Sistema", baseUrl: "https://app.test/", loginUrl: "https://app.test/login",
    profiles: [{ profile: "admin", username: "a@b.c" }], cases,
    report: { createdAt: new Date().toISOString(), totalTests: cases.length, passed: cases.length - 1, failed: 1, regressions: 0 },
  };
}
