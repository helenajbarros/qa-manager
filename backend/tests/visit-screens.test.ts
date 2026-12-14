import { jest } from "@jest/globals";
jest.mock("../src/config/db", () => ({ prisma: {} }));
import { parseVisitItems, splitVisit } from "../src/services/visit-screens";

describe("telas para sempre visitar", () => {
  it("lê uma por linha, sem repetir nem vazios", () => {
    expect(parseVisitItems("/startups\n\n /editais \n/startups\n“Eventos”")).toEqual(["/startups", "/editais", "Eventos"]);
  });
  it("separa endereços de nomes de menu", () => {
    expect(splitVisit(["/startups", "https://x.com/a", "Eventos"])).toEqual({ urls: ["/startups", "https://x.com/a"], labels: ["Eventos"] });
  });
  it("limita a 60", () => {
    expect(parseVisitItems(Array.from({ length: 100 }, (_, i) => `/t${i}`))).toHaveLength(60);
  });
});
