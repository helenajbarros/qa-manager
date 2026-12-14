jest.mock("../src/config/db", () => ({ prisma: {} }));
import { classifyProbe, compareAccess } from "../src/services/access-matrix.service";

describe("classifyProbe", () => {
  it("estados", () => {
    expect(classifyProbe("/admin", "/admin", 200, "Painel", false)).toBe("aberta");
    expect(classifyProbe("/admin", "/login", 200, "Entrar", true)).toBe("login");
    expect(classifyProbe("/admin", "/admin", 403, "", false)).toBe("negada");
    expect(classifyProbe("/admin", "/admin", 200, "Acesso negado", false)).toBe("negada");
    expect(classifyProbe("/x", "/x", 500, "", false)).toBe("erro");
  });
});

describe("compareAccess", () => {
  const m = (o: Record<string, any>) => new Map(Object.entries(o).map(([k, v]) => [k, { state: v, httpStatus: 200, finalPath: k }]));
  const paths = ["/", "/admin/usuarios", "/clientes"];
  const r = compareAccess("admin", {
    admin: m({ "/": "aberta", "/admin/usuarios": "aberta", "/clientes": "aberta" }),
    comum: m({ "/": "aberta", "/admin/usuarios": "aberta", "/clientes": "aberta" }),
    "anônimo": m({ "/": "aberta", "/admin/usuarios": "login", "/clientes": "login" }),
  }, paths);
  it("acusa perfil comum em tela administrativa", () => {
    expect(r.findings.some((f) => f.severity === "alto" && /comum.*\/admin\/usuarios/.test(f.message))).toBe(true);
  });
  it("tela comum aberta ao anônimo vira info; telas protegidas não geram achado", () => {
    expect(r.findings.some((f) => f.severity === "info" && f.message.includes("/ abre SEM login"))).toBe(true);
    expect(r.findings.some((f) => f.message.includes("/clientes"))).toBe(false);
  });
});
