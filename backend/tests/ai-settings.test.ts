import { looksLikeApiKey } from "../src/services/ai-settings.service";
test("valida o formato da chave", () => {
  expect(looksLikeApiKey("sk-ant-api03-abcdefghijklmnopqrstuvwxyz_-123")).toBe(true);
  expect(looksLikeApiKey("sk-ant-usr-" + "a".repeat(30))).toBe(true);
  expect(looksLikeApiKey("minha chave")).toBe(false);
  expect(looksLikeApiKey("sk-ant-")).toBe(false);
});
