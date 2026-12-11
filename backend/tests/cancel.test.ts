const updates: any[] = [];
jest.mock("../src/config/db", () => ({
  prisma: {
    autopilotRun: { findMany: async () => [{ id: "r1" }], update: async (a: any) => { updates.push(a); return {}; } },
    execution: { updateMany: async () => ({}) },
  },
}));
jest.mock("../src/config/queue", () => ({ executionQueue: { getJobs: async () => [], add: async () => ({}) } }));

import { CancelledError, cancelAutopilot } from "../src/services/autopilot.service";

test("CancelledError é identificável", () => {
  const e = new CancelledError();
  expect(e).toBeInstanceOf(Error);
  expect(e.name).toBe("CancelledError");
});

test("cancelar marca a rodada como CANCELLED", async () => {
  const n = await cancelAutopilot("p1");
  expect(n).toBe(1);
  expect(updates[0].data.status).toBe("CANCELLED");
  expect(updates[0].where.id).toBe("r1");
});

import { executionWaitMs } from "../src/services/autopilot.service";
test("tempo de espera cresce com a quantidade de testes", () => {
  expect(executionWaitMs(10, 2)).toBe(25 * 60 * 1000);
  expect(executionWaitMs(399, 2)).toBeGreaterThan(25 * 60 * 1000);
  expect(executionWaitMs(399, 4)).toBeLessThan(executionWaitMs(399, 2));
  expect(executionWaitMs(100000, 1)).toBe(4 * 60 * 60 * 1000);
});
