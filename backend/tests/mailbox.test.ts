jest.mock("../src/config/db", () => ({ prisma: {} }));
import { extractCode, parseAddress } from "../src/services/mailbox.service";
import { generateEmailDescartavel, generateSenhaPadrao, resetPerson } from "../src/services/br-docs";

describe("mailbox", () => {
  it("extrai o código", () => {
    expect(extractCode("Seu código de verificação é 483920. Válido por 10 min")).toBe("483920");
    expect(extractCode("Use 1234 para entrar")).toBe("1234");
    expect(extractCode("sem número")).toBe("");
  });
  it("valida endereço", () => {
    expect(parseAddress("Foo@YopMail.com")).toEqual({ name: "foo", domain: "yopmail.com" });
    expect(() => parseAddress("x")).toThrow();
  });
  it("e-mail é o mesmo no script e muda no próximo; senha padrão", () => {
    resetPerson();
    const a = generateEmailDescartavel();
    expect(generateEmailDescartavel()).toBe(a);
    resetPerson();
    expect(generateEmailDescartavel()).not.toBe(a);
    expect(a).toMatch(/@yopmail\.com$/);
    expect(generateSenhaPadrao()).toBe("@Senha123");
  });
});
