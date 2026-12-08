import { mapStatus } from "../src/services/clickupService";

describe("mapStatus – quadro real (EN + PT)", () => {
  const m = (status: string, type = "custom") => mapStatus({ status, type });
  it("mapeia os nomes do quadro", () => {
    expect(m("BACKLOG", "open")).toBe("open");
    expect(m("BLOCKED")).toBe("open");
    expect(m("PENDING")).toBe("open");
    expect(m("EM PROGRESSO")).toBe("in_progress");
    expect(m("COMPLETED", "done")).toBe("fixed");
    expect(m("IN REVIEW")).toBe("in_review");
    expect(m("FINISHED", "closed")).toBe("closed");
    expect(m("FINISHED")).toBe("closed");
  });
  it("IN REVIEW vence o tipo", () => {
    expect(m("IN REVIEW", "open")).toBe("in_review");
    expect(m("In Review", "done")).toBe("in_review");
  });
  it("acentos, caixa e separadores", () => {
    expect(m("EM REVISÃO")).toBe("in_review");
    expect(m("Em_Revisão")).toBe("in_review");
    expect(m("Concluído", "done")).toBe("fixed");
    expect(m("Em  andamento")).toBe("in_progress");
    expect(m("in-progress")).toBe("in_progress");
  });
  it("mantém comportamento antigo", () => {
    expect(m("open", "open")).toBe("open");
    expect(m("Fechado", "closed")).toBe("closed");
    expect(m("Resolvido", "done")).toBe("fixed");
    expect(m("Aguardando reteste")).toBe("in_review");
  });
  it("desconhecido sem tipo útil → null", () => {
    expect(m("xyz")).toBeNull();
    expect(mapStatus(null)).toBeNull();
  });
  it("desconhecido com tipo usa o tipo", () => {
    expect(m("xyz", "done")).toBe("fixed");
    expect(m("xyz", "closed")).toBe("closed");
  });
});

import { pickClickupStatus } from "../src/services/clickupService";
describe("pickClickupStatus", () => {
  const list = [
    { status: "BLOCKED", type: "custom" }, { status: "PENDING", type: "custom" }, { status: "BACKLOG", type: "open" },
    { status: "EM PROGRESSO", type: "custom" }, { status: "IN REVIEW", type: "custom" },
    { status: "COMPLETED", type: "done" }, { status: "FINISHED", type: "closed" },
  ];
  it("escolhe o status certo em cada lado", () => {
    expect(pickClickupStatus("open", list)).toBe("BACKLOG");
    expect(pickClickupStatus("in_progress", list)).toBe("EM PROGRESSO");
    expect(pickClickupStatus("in_review", list)).toBe("IN REVIEW");
    expect(pickClickupStatus("fixed", list)).toBe("COMPLETED");
    expect(pickClickupStatus("closed", list)).toBe("FINISHED");
  });
});
