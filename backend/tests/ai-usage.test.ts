import { quotaDecision } from "../src/services/ai-usage.service";
const day = { ana: { calls: 5, inTok: 0, outTok: 0 }, bia: { calls: 3, inTok: 0, outTok: 0 } };
test("limite por pessoa", () => {
  expect(quotaDecision(day, "ana", { dailyPerUser: 5, dailyTotal: 0 }).ok).toBe(false);
  expect(quotaDecision(day, "bia", { dailyPerUser: 5, dailyTotal: 0 }).ok).toBe(true);
});
test("limite total do sistema", () => {
  expect(quotaDecision(day, "bia", { dailyPerUser: 0, dailyTotal: 8 }).ok).toBe(false);
  expect(quotaDecision(day, "bia", { dailyPerUser: 0, dailyTotal: 9 }).ok).toBe(true);
});
test("0 = sem limite; dia vazio libera", () => {
  expect(quotaDecision(day, "ana", { dailyPerUser: 0, dailyTotal: 0 }).ok).toBe(true);
  expect(quotaDecision({}, "x", { dailyPerUser: 1, dailyTotal: 1 }).ok).toBe(true);
});

import { costOf } from "../src/services/ai-usage.service";
describe("custo estimado", () => {
  it("tokens × preço por milhão", () => {
    expect(costOf(1_000_000, 1_000_000, { priceIn: 3, priceOut: 15, credit: 0, since: "" })).toBeCloseTo(18);
    expect(costOf(0, 0, { priceIn: 3, priceOut: 15, credit: 0, since: "" })).toBe(0);
  });
});
