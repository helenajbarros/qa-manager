import { extractTestData, accessLines, showPasswordInBugs, fieldName } from "../src/services/bug-context";
import { bugDescription } from "../src/services/bug-writer";

describe("contexto do teste no bug", () => {
  it("lê os valores digitados do script", () => {
    const script = [
      `await page.locator("input[name=\\"nome\\"]").fill("Startup Teste 123");`,
      `await page.fill("#cnpj", "11.222.333/0001-81");`,
      `await page.getByLabel("E-mail").or(page.locator("xpath=//label")).first().fill("a@b.com");`,
      `await page.locator("select[name=\\"area\\"]").selectOption("Saúde");`,
      `await page.locator("input[type=password]").fill("Segredo@1");`,
      `await page.fill("input[name=senha]", "Segredo@1");`,
    ].join("\n");
    const d = extractTestData(script);
    expect(d.map((x) => `${x.field}=${x.value}`)).toEqual(["nome=Startup Teste 123", "cnpj=11.222.333/0001-81", "E-mail=a@b.com", "area=Saúde", "input[type=password]=Segredo@1", "senha=Segredo@1"]);
    expect(d.find((x) => x.field === "senha")?.secret).toBe(true);
  });
  it("nome do campo", () => {
    expect(fieldName('page.locator("[placeholder=\\"Digite o nome\\"]")')).toBe("Digite o nome");
  });
  it("senha: oculta fora de homologação, visível em homologação, e o env manda", () => {
    delete process.env.BUG_SHOW_PASSWORD;
    expect(showPasswordInBugs("https://incubadora-staging.exemplo.gov.br")).toBe(true);
    expect(showPasswordInBugs("https://app.exemplo.com.br")).toBe(false);
    process.env.BUG_SHOW_PASSWORD = "false";
    expect(showPasswordInBugs("https://x-staging.com")).toBe(false);
    delete process.env.BUG_SHOW_PASSWORD;
  });
  it("seção entra na descrição do bug", () => {
    const l = accessLines({ profile: "Gestor", username: "gestor@x.com", password: "Abc@123" }, [{ field: "nome", value: "Startup A" }, { field: "senha", value: "Abc@123", secret: true }], false);
    expect(l).toEqual(["Perfil usado no teste: Gestor", "Login: gestor@x.com", "Senha: Abc@123", "nome: Startup A", "senha: ••••••"]);
    const d = bugDescription({ module: "Startups", testTitle: "t", steps: [], severity: "MAJOR", priority: "HIGH", access: { profile: "Gestor", username: "g@x.com", password: null }, testData: [{ field: "nome", value: "Startup A" }] } as any);
    expect(d).toContain("DADOS PARA TESTAR");
    expect(d).toContain("- Perfil usado no teste: Gestor");
    expect(d).toContain("- Senha: oculta");
    expect(d).toContain("- nome: Startup A");
    const shown = bugDescription({ module: "Startups", testTitle: "t", steps: [], severity: "MAJOR", priority: "HIGH", access: { profile: "Gestor", username: "g@x.com", password: "Abc@123" }, showSecrets: true } as any);
    expect(shown).toContain("- Senha: Abc@123");
  });
});
