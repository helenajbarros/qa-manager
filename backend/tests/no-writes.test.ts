jest.mock("playwright", () => ({ chromium: {} }));
jest.mock("../src/config/db", () => ({ prisma: {} }));
import { isAuthUrl } from "../src/services/executor.service";
describe("conferência (noWrites)", () => {
  it("deixa login/sessão passar e bloqueia o resto", () => {
    expect(isAuthUrl("https://api.x.gov.br/api/v1/auth/login")).toBe(true);
    expect(isAuthUrl("https://api.x.gov.br/api/v1/token/refresh")).toBe(true);
    expect(isAuthUrl("https://api.x.gov.br/api/v1/notices")).toBe(false);
    expect(isAuthUrl("https://api.x.gov.br/api/v1/startups")).toBe(false);
  });
});
import { isReadLikeUrl } from "../src/services/executor.service";
describe("POST de consulta passa", () => {
  it("lista/busca passam; cadastro não", () => {
    expect(isReadLikeUrl("https://api.x/api/v1/notices/list/acl")).toBe(true);
    expect(isReadLikeUrl("https://api.x/api/v1/users/search?q=a")).toBe(true);
    expect(isReadLikeUrl("https://api.x/api/v1/startups")).toBe(false);
    expect(isReadLikeUrl("https://api.x/api/v1/notices")).toBe(false);
    expect(isReadLikeUrl("https://api.x/api/v1/users/create")).toBe(false);
  });
});
