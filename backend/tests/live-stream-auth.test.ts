import jwt from "jsonwebtoken";
import { isAuthorizedLiveRequest } from "../src/services/live-stream.service";

const SECRET = "segredo-de-teste";

describe("isAuthorizedLiveRequest", () => {
  const valid = jwt.sign({ sub: "1", role: "ADMIN" }, SECRET, { expiresIn: "1h" });

  it("aceita um token válido na query string", () => {
    expect(isAuthorizedLiveRequest(`/ws/live?executionId=abc&token=${valid}`, SECRET)).toBe(true);
  });

  it("recusa sem token", () => {
    expect(isAuthorizedLiveRequest("/ws/live?executionId=abc", SECRET)).toBe(false);
  });

  it("recusa token assinado com outro segredo", () => {
    const forged = jwt.sign({ sub: "1", role: "ADMIN" }, "outro-segredo");
    expect(isAuthorizedLiveRequest(`/ws/live?executionId=abc&token=${forged}`, SECRET)).toBe(false);
  });

  it("recusa token expirado", () => {
    const expired = jwt.sign({ sub: "1" }, SECRET, { expiresIn: -10 });
    expect(isAuthorizedLiveRequest(`/ws/live?executionId=abc&token=${expired}`, SECRET)).toBe(false);
  });

  it("recusa quando o servidor não tem JWT_SECRET configurado", () => {
    expect(isAuthorizedLiveRequest(`/ws/live?executionId=abc&token=${valid}`, undefined)).toBe(false);
  });
});
