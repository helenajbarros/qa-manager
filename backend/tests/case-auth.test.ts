import { jest } from "@jest/globals";
jest.mock("../src/config/db", () => ({
  prisma: {
    testData: {
      findMany: async () => [
        { name: "Admin", data: { username: "admin@x.com", passwordEnc: "enc-admin" } },
        { name: "Gestor", data: { username: "gestor@x.com", passwordEnc: "enc-gestor" } },
        { name: "Membro", data: { username: "membro@x.com", passwordEnc: "" } },
      ],
    },
  },
}));
jest.mock("../src/utils/secret", () => ({ revealSecret: (x: string) => (x ? `senha-${x}` : ""), encryptSecret: (x: string) => x }));
import { resolveCaseAuth } from "../src/services/test-data.service";

const project: any = { id: "p", baseUrl: "https://app.test", authLoginUrl: null, authUsername: null, authPassword: null };

describe("login do caso e da rodada", () => {
  it("perfil citado no caso vale mais que o perfil da rodada", async () => {
    const r = await resolveCaseAuth(project, "Usuário logado como Gestor", "Admin");
    expect(r.auth?.username).toBe("gestor@x.com");
  });
  it("sem perfil no caso, usa o perfil escolhido na rodada", async () => {
    const r = await resolveCaseAuth(project, "Estar na tela inicial", "Gestor");
    expect(r.auth?.username).toBe("gestor@x.com");
    expect(r.auth?.profile).toBe("Gestor");
  });
  it("perfil sem senha ou inexistente não cai em outro login", async () => {
    expect((await resolveCaseAuth(project, "Usuário logado como Membro")).missingProfile).toBe("Membro");
    expect((await resolveCaseAuth(project, "", "Supervisor")).missingProfile).toBe("Supervisor");
  });
});
