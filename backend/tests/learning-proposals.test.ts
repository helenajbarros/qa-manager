const rows: any[] = [];
jest.mock("../src/config/db", () => ({
  prisma: {
    testData: {
      findMany: jest.fn(async ({ where }: any) => rows.filter((r) => r.projectId === where.projectId && r.kind === where.kind)),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const k = where.projectId_kind_name;
        const ex = rows.find((r) => r.projectId === k.projectId && r.kind === k.kind && r.name === k.name);
        if (ex) { Object.assign(ex, { data: update.data ?? ex.data }); return ex; }
        const row = { id: String(rows.length + 1), ...create };
        rows.push(row);
        return row;
      }),
      deleteMany: jest.fn(async ({ where }: any) => { const i = rows.findIndex((r) => r.id === where.id); if (i >= 0) rows.splice(i, 1); }),
    },
  },
}));
import { extractMeasures, mergeObservations, proposalsFromObservations, proposalsFromAccess, saveProposals, listProposals, resolveProposal, saveObservations, loadObservations } from "../src/services/learning-proposals.service";
import { loadMemory } from "../src/services/robot-memory.service";
import { checkRules } from "../src/services/rules-engine";

describe("aprender observando", () => {
  it("lê medidas com rótulo", () => {
    const m = extractMeasures("Desconto aplicado: 10%\nTaxa de serviço: R$ 5,00\nTotal: R$ 1.200,00\nCamiseta R$ 59,90");
    expect(m.map((x) => `${x.label}=${x.value}${x.unit}`)).toEqual(["desconto=10%", "taxa de servico=5R$"]);
  });
  it("só propõe depois de 3 leituras e não repete regra existente", () => {
    let obs = mergeObservations([], extractMeasures("Desconto: 5%"));
    obs = mergeObservations(obs, extractMeasures("Desconto: 10%"));
    expect(proposalsFromObservations(obs, [])).toEqual([]);
    obs = mergeObservations(obs, extractMeasures("Desconto: 8%"));
    const p = proposalsFromObservations(obs, []);
    expect(p).toHaveLength(1);
    expect(p[0].text).toBe("desconto máximo é 10%");
    expect(proposalsFromObservations(obs, ["o desconto máximo é 15%"])).toEqual([]);
  });
  it("fluxo completo: propõe, aceita, vira regra que o robô confere; recusar não propõe de novo", async () => {
    const pid = "p1";
    let obs = mergeObservations([], ["Desconto: 5%", "Desconto: 10%", "Desconto: 8%"].flatMap(extractMeasures));
    await saveObservations(pid, obs);
    expect((await loadObservations(pid))[0].count).toBe(3);
    expect(await saveProposals(pid, proposalsFromObservations(obs, []))).toBe(1);
    expect(await saveProposals(pid, proposalsFromObservations(obs, []))).toBe(0); // já pendente
    const [prop] = await listProposals(pid);
    expect(await resolveProposal(pid, prop.id, true)).toBe(true);
    const mem = await loadMemory(pid);
    expect(mem.rules.map((r) => r.text)).toEqual(["desconto máximo é 10%"]);
    expect(checkRules("Desconto aplicado: 25%", mem.rules.map((r) => r.text))).toHaveLength(1);
    expect(await listProposals(pid)).toEqual([]);

    // recusa: não volta
    obs = mergeObservations([], ["Juros: 1%", "Juros: 2%", "Juros: 3%"].flatMap(extractMeasures));
    await saveProposals(pid, proposalsFromObservations(obs, []));
    const [j] = await listProposals(pid);
    await resolveProposal(pid, j.id, false);
    expect(await saveProposals(pid, proposalsFromObservations(obs, []))).toBe(0);
  });
  it("tela que abre sem login vira proposta de 'pública'; aceitar guarda a tela", async () => {
    const props = proposalsFromAccess([{ message: "/ajuda abre SEM login. Confira se esta tela deveria ser pública." }, { message: "/admin abre SEM login. É uma tela sensível: confira a proteção de acesso." }]);
    expect(props.map((p) => p.text)).toEqual(["/ajuda"]);
    await saveProposals("p2", props);
    const [p] = await listProposals("p2");
    await resolveProposal("p2", p.id, true);
    expect((await loadMemory("p2")).publicPaths.has("/ajuda")).toBe(true);
  });
});
