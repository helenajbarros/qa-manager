jest.mock("../src/config/db", () => ({ prisma: {} }));
import { analyzeHeaders, analyzeCookies } from "../src/services/security-checks.service";

describe("segurança básica", () => {
  it("cabeçalhos ausentes e tecnologia exposta", () => {
    const f = analyzeHeaders({ "X-Powered-By": "Express" }, true, "/");
    const msgs = f.map((x) => x.message).join(" | ");
    expect(msgs).toMatch(/Content-Security-Policy/);
    expect(msgs).toMatch(/HSTS/);
    expect(msgs).toMatch(/Revela tecnologia/);
  });
  it("site bem configurado não gera achados", () => {
    const f = analyzeHeaders({
      "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "strict-transport-security": "max-age=31536000",
      "referrer-policy": "no-referrer",
    }, true, "/");
    expect(f).toEqual([]);
  });
  it("cookie de sessão sem HttpOnly é severidade alta", () => {
    const f = analyzeCookies([{ name: "session", httpOnly: false, secure: true, sameSite: "Lax" }], true);
    expect(f[0]).toMatchObject({ severity: "alto" });
    expect(analyzeCookies([{ name: "tema", httpOnly: false, secure: true }], true)).toEqual([]);
  });
});
