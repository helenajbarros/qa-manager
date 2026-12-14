import { jest } from "@jest/globals";
jest.mock("../src/config/db", () => ({ prisma: {} }));
import { profileFromText } from "../src/services/test-data.service";

describe("perfil pedido na pré-condição", () => {
  it("reconhece 'logado como X'", () => {
    expect(profileFromText("Usuário logado como Gestor")).toBe("Gestor");
    expect(profileFromText("Usuário logado como Admin; existe um usuário criado só para este teste")).toBe("Admin");
    expect(profileFromText("Usuária logada com o perfil Supervisor")).toBe("Supervisor");
    expect(profileFromText("Usuário logado como administrador")).toBe("administrador");
  });
  it("sem pedido de perfil devolve null", () => {
    expect(profileFromText("Estar na tela inicial")).toBeNull();
    expect(profileFromText("")).toBeNull();
    expect(profileFromText(undefined)).toBeNull();
    expect(profileFromText("Usuário logado como usuário")).toBeNull();
  });
});
