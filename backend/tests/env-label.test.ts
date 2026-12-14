import { detectEnvLabel, sameEnv } from "../src/services/env-label";

describe("env-label", () => {
  it("reconhece staging e homologação pelo endereço", () => {
    expect(detectEnvLabel("https://staging.pthi.edu.br/x")?.key).toBe("staging");
    expect(detectEnvLabel("https://pthi-stg.app.com")?.key).toBe("staging");
    expect(detectEnvLabel("https://homolog.pthi.edu.br")?.label).toBe("Homologação");
    expect(detectEnvLabel("https://hml-app.empresa.com")?.key).toBe("homologacao");
  });
  it("endereço de produção ou desconhecido não ganha rótulo", () => {
    expect(detectEnvLabel("https://pthi.edu.br")).toBeNull();
    expect(detectEnvLabel("lixo")).toBeNull();
    expect(detectEnvLabel(null)).toBeNull();
  });
  it("escolha manual vence o endereço", () => {
    expect(detectEnvLabel("https://staging.x.com", "Homologação")?.key).toBe("homologacao");
    expect(detectEnvLabel("https://x.com", "Pré-venda")?.label).toBe("Pré-venda");
  });
  it("só compara rodadas do mesmo ambiente", () => {
    const st = detectEnvLabel("https://staging.x.com"), hm = detectEnvLabel("https://homolog.x.com");
    expect(sameEnv(st, hm)).toBe(false);
    expect(sameEnv(st, st)).toBe(true);
    expect(sameEnv(st, null)).toBe(true);
  });
});
