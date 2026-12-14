import { pickProjectByQm } from "../src/services/qm-project-match";

const projects = [{ id: "a1", name: "PTHI" }, { id: "b2", name: "Outro" }, { id: "c3", name: "Pthi " }];

describe("projeto do QA Manager → projeto do Autopilot", () => {
  it("o vínculo vence o nome", () => {
    const r = pickProjectByQm([{ projectId: "b2", targetProjectId: 7 }], projects, 7, "PTHI");
    expect(r).toEqual({ projectId: "b2", by: "link" });
  });
  it("vale também o projeto que o robô criou no QA Manager", () => {
    expect(pickProjectByQm([{ projectId: "b2", qmProjectId: 9 }], projects, 9, "").projectId).toBe("b2");
  });
  it("sem vínculo, casa pelo nome (sem diferenciar maiúsculas) quando é único", () => {
    expect(pickProjectByQm([], [{ id: "a1", name: "PTHI" }, { id: "b2", name: "Outro" }], 7, "pthi")).toEqual({ projectId: "a1", by: "name" });
  });
  it("nome repetido ou inexistente: não chuta", () => {
    expect(pickProjectByQm([], projects, 7, "pthi").projectId).toBeNull();
    expect(pickProjectByQm([], projects, 7, "Inexistente").projectId).toBeNull();
    expect(pickProjectByQm([], projects, undefined, "").projectId).toBeNull();
  });
  it("dois projetos ligados ao mesmo projeto do QA Manager: não chuta no vínculo e tenta o nome", () => {
    const r = pickProjectByQm([{ projectId: "a1", targetProjectId: 7 }, { projectId: "b2", targetProjectId: 7 }], [{ id: "a1", name: "PTHI" }, { id: "b2", name: "X" }], 7, "PTHI");
    expect(r).toEqual({ projectId: "a1", by: "name" });
  });
});
