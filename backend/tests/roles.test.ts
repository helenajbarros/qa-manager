import { denyReason } from "../src/middleware/roles";
test("leitura é liberada para todos; leitores não escrevem", () => {
  expect(denyReason("READER", "GET", "/bugs")).toBeNull();
  expect(denyReason("READER", "POST", "/autopilot", { noWrites: true })).not.toBeNull();
  expect(denyReason("CLIENT", "PUT", "/test-cases/1")).not.toBeNull();
});
test("desenvolvedor atualiza bugs", () => {
  expect(denyReason("DEVELOPER", "PUT", "/bugs/1")).toBeNull();
  expect(denyReason("DEVELOPER", "POST", "/autopilot")).not.toBeNull();
});
test("QA roda só conferir, mas não grava no sistema", () => {
  expect(denyReason("QA", "POST", "/autopilot", { noWrites: true })).toBeNull();
  expect(denyReason("QA", "POST", "/autopilot", { noWrites: false })).not.toBeNull();
  expect(denyReason("QA", "POST", "/autopilot", { noWrites: true, deleteOwn: true })).not.toBeNull();
  expect(denyReason("QA", "POST", "/autopilot/abc-123/send")).not.toBeNull();
  expect(denyReason("QA", "POST", "/autopilot/qa-manager/send")).toBeNull();
  expect(denyReason("QA", "POST", "/autopilot/cancel")).toBeNull();
  expect(denyReason("QA", "POST", "/autopilot/abc/ai-finding")).toBeNull();
  expect(denyReason("QA", "PUT", "/autopilot/schedule")).not.toBeNull();
  expect(denyReason("QA", "DELETE", "/projects/9")).not.toBeNull();
});
test("líder e admin podem tudo da operação", () => {
  expect(denyReason("QA_MANAGER", "POST", "/autopilot", { noWrites: false })).toBeNull();
  expect(denyReason("QA_MANAGER", "POST", "/autopilot/abc/send")).toBeNull();
  expect(denyReason("ADMIN", "DELETE", "/projects/9")).toBeNull();
});
test("login sempre liberado; perfil desconhecido vira leitor", () => {
  expect(denyReason("READER", "POST", "/auth/login")).toBeNull();
  expect(denyReason(undefined, "POST", "/bugs")).not.toBeNull();
});
