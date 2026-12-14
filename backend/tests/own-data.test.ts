import { sanitizeTag, setAutoTag, getAutoTag, DEFAULT_TAG } from "../src/services/own-data";
import { autoValue } from "../src/services/deep-crawl";

jest.mock("../src/config/db", () => ({ prisma: {} }));

describe("tag do que o robô cria", () => {
  afterEach(() => setAutoTag());

  it("aceita tags simples e volta ao padrão quando é inválida", () => {
    expect(sanitizeTag("TESTE-QA")).toBe("TESTE-QA");
    expect(sanitizeTag("  qa robo  ")).toBe("qa robo");
    for (const bad of ["", " ", "a", "x".repeat(40), "<script>", "a;b", undefined, null, 5]) expect(sanitizeTag(bad as any)).toBe(DEFAULT_TAG);
  });

  it("os textos criados levam a tag escolhida", () => {
    setAutoTag("TESTE-QA");
    expect(getAutoTag()).toBe("TESTE-QA");
    const f: any = { name: "nome", id: "nome", type: "text", tag: "input", selector: "#nome", label: "Nome do projeto" };
    expect(autoValue(new Map(), f).value.startsWith("TESTE-QA ")).toBe(true);
    setAutoTag();
    expect(autoValue(new Map(), f).value.startsWith("QA-AUTO ")).toBe(true);
  });
});
