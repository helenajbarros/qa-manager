import { jest } from "@jest/globals";
jest.mock("../src/config/db", () => ({ prisma: {} }));
import { expectHelper } from "../src/services/executor.service";

describe("expect do executor", () => {
  it("usa a mensagem própria no erro", () => {
    expect(() => expectHelper(false, "Resultado esperado não ocorreu: X").toBe(true)).toThrow(/Resultado esperado não ocorreu: X\n\nExpected: true\nReceived: false/);
  });
  it("sem mensagem mantém o texto antigo", () => {
    expect(() => expectHelper(1).toBe(2)).toThrow('Esperado "2", recebido "1"');
  });
  it("toBeVisible falha com a mensagem quando o elemento não aparece", async () => {
    const loc = { waitFor: async () => { throw new Error("timeout"); } };
    await expect(expectHelper(loc, "A janela (modal) esperada não abriu").toBeVisible()).rejects.toThrow(/A janela \(modal\) esperada não abriu/);
    await expect(expectHelper({ waitFor: async () => {} }).toBeVisible()).resolves.toBeUndefined();
  });
});
