const td: any[] = [];
const cases: any[] = [];
let seq = 0;
const match = (r: any, w: any = {}) => Object.entries(w).every(([k, v]) => (v && typeof v === "object" ? true : r[k] === v));
jest.mock("../src/config/db", () => ({
  prisma: {
    project: { findUnique: jest.fn(async () => ({ id: "p1", name: "Loja <Teste>", baseUrl: "http://x" })) },
    testCase: {
      create: jest.fn(async ({ data }: any) => { const r = { id: "c" + ++seq, ...data }; cases.push(r); return r; }),
      findMany: jest.fn(async () => cases),
    },
    testData: {
      findMany: jest.fn(async ({ where = {} }: any = {}) => td.filter((r) => match(r, where))),
      findUnique: jest.fn(async ({ where }: any) => { const k = where.projectId_kind_name; return td.find((r) => r.projectId === k.projectId && r.kind === k.kind && r.name === k.name) || null; }),
      create: jest.fn(async ({ data }: any) => { const r = { id: "t" + ++seq, createdAt: new Date(seq), ...data }; td.push(r); return r; }),
      update: jest.fn(async ({ where, data }: any) => { const r = td.find((x) => x.id === where.id); Object.assign(r, data); return r; }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const k = where.projectId_kind_name;
        const ex = td.find((r) => r.projectId === k.projectId && r.kind === k.kind && r.name === k.name);
        if (ex) { Object.assign(ex, update); return ex; }
        const r = { id: "t" + ++seq, createdAt: new Date(seq), ...create }; td.push(r); return r;
      }),
      deleteMany: jest.fn(async ({ where }: any) => { for (let i = td.length - 1; i >= 0; i--) if (match(td[i], where)) td.splice(i, 1); }),
      count: jest.fn(async () => 0),
    },
  },
}));
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { addChat, listChat, editChat, deleteChat, clearChat } from "../src/services/chat-history.service";
import { extractText, rulesFromText, learnFromDocument, listDocs, deleteDoc } from "../src/services/docs-reader.service";
import { listProposals, resolveProposal } from "../src/services/learning-proposals.service";
import { loadMemory, addRule, updateRule } from "../src/services/robot-memory.service";
import { gatherKnowledge, renderKnowledgeHtml, renderKnowledgeMarkdown, renderKnowledgeDocx } from "../src/services/knowledge-doc.service";

describe("histórico do chat", () => {
  it("guarda, edita, apaga uma mensagem e limpa tudo — por projeto", async () => {
    const a = await addChat("p1", "eu", "Regra: x");
    await addChat("p1", "robo", "Anotado");
    await addChat("p2", "eu", "outro projeto");
    expect((await listChat("p1")).map((m) => m.text)).toEqual(["Regra: x", "Anotado"]);
    expect(await editChat("p1", a.id, "Regra: y")).toBe(true);
    expect((await listChat("p1"))[0].text).toBe("Regra: y");
    expect(await editChat("p1", "nao-existe", "z")).toBe(false);
    await deleteChat("p1", a.id);
    expect(await listChat("p1")).toHaveLength(1);
    await clearChat("p1");
    expect(await listChat("p1")).toHaveLength(0);
    expect(await listChat("p2")).toHaveLength(1);
  });
});

describe("regras editáveis", () => {
  it("edita o texto e recusa pergunta/curto", async () => {
    await addRule("p1", "o desconto máximo é 10%");
    const [r] = (await loadMemory("p1")).rules;
    expect(await updateRule("p1", r.id, "Regra: o desconto máximo é 15%")).toBe(true);
    expect((await loadMemory("p1")).rules[0].text).toBe("o desconto máximo é 15%");
    expect(await updateRule("p1", r.id, "ab")).toBe(false);
  });
});

describe("leitura de documentos", () => {
  it("acha frases de regra (sem IA) e ignora o resto", () => {
    const t = "Introdução ao sistema de vendas.\n- O desconto máximo permitido é de 10%.\n1) O CPF é obrigatório no cadastro de cliente;\nO sistema é bonito e rápido.\nPedidos cancelados não podem ser editados.";
    expect(rulesFromText(t)).toEqual(["O desconto máximo permitido é de 10%", "O CPF é obrigatório no cadastro de cliente", "Pedidos cancelados não podem ser editados"]);
  });
  it("extrai texto de txt, docx e xlsx", async () => {
    expect(await extractText("a.txt", Buffer.from("olá"))).toBe("olá");
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document><w:body><w:p><w:r><w:t>O frete mínimo é R$ 5,00.</w:t></w:r></w:p><w:p><w:r><w:t>Segunda &amp; linha</w:t></w:r></w:p></w:body></w:document>');
    const docx = await zip.generateAsync({ type: "nodebuffer" });
    expect(await extractText("r.docx", docx)).toBe("O frete mínimo é R$ 5,00.\nSegunda & linha\n");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Campos");
    ws.addRow(["Campo", "Obrigatório"]);
    ws.addRow(["CPF", "Sim"]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    expect(await extractText("c.xlsx", xlsx)).toContain("CPF | Sim");
    await expect(extractText("x.exe", Buffer.from("a"))).rejects.toThrow(/não suportado/);
  });
  it("vira sugestões; aceitar cria a regra; recusar não propõe de novo", async () => {
    const s = await learnFromDocument("p3", "requisitos.txt", "O desconto máximo permitido é 10%.\nO CPF é obrigatório no cadastro de cliente.\nTexto qualquer sem regra nenhuma aqui dentro.");
    expect(s).toMatchObject({ rules: 2, cases: 0, usedAI: false });
    const props = await listProposals("p3");
    expect(props.map((p) => p.text)).toEqual(["O desconto máximo permitido é 10%", "O CPF é obrigatório no cadastro de cliente"]);
    expect(props[0].why).toMatch(/requisitos\.txt/);
    await resolveProposal("p3", props[0].id, true);
    await resolveProposal("p3", props[1].id, false);
    expect((await loadMemory("p3")).rules.map((r) => r.text)).toEqual(["O desconto máximo permitido é 10%"]);
    await learnFromDocument("p3", "de-novo.txt", "O desconto máximo permitido é 10%.\nO CPF é obrigatório no cadastro de cliente.");
    expect(await listProposals("p3")).toEqual([]); // já aceita e já recusada
    expect((await listDocs("p3")).length).toBe(2);
    await deleteDoc("p3", (await listDocs("p3"))[0].id as string);
    expect((await listDocs("p3")).length).toBe(1);
  });
  it("caso sugerido (IA) vira caso de teste ao aceitar", async () => {
    td.push({ id: "tx", projectId: "p4", kind: "memory", name: "prop:x", data: { type: "proposal", proposal: { kind: "case", text: "Cadastrar cliente", why: "doc", fp: "prop:x", steps: [{ action: "Acessar Clientes", expected: "" }] } } });
    await resolveProposal("p4", "tx", true);
    expect(cases.at(-1)).toMatchObject({ title: "Cadastrar cliente", tags: ["doc-sugerido"], projectId: "p4" });
  });
});

describe("documento de regras gerado", () => {
  it("HTML, Markdown e Word com o que foi ensinado (e escapado)", async () => {
    await addRule("p1", "o frete mínimo é R$ 5,00");
    td.push({ id: "f1", projectId: "p1", kind: "field", name: "cpf", confirmed: true, data: { type: "cpf", valid: ["{{cpf_valido}}"], invalid: ["123"] } });
    td.push({ id: "pb", projectId: "p1", kind: "memory", name: "public:/ajuda", data: { type: "public", path: "/ajuda" } });
    cases.push({ id: "c9", projectId: "p1", title: "Fluxo <A>", module: "X", steps: [{ action: "Acessar /a", expected: "Abre" }], tags: [] });
    const k = await gatherKnowledge("p1");
    expect(k.rules).toContain("o frete mínimo é R$ 5,00");
    const html = renderKnowledgeHtml(k);
    expect(html).toContain("Loja &lt;Teste&gt;");
    expect(html).toContain("o frete mínimo é R$ 5,00");
    expect(html).toContain("/ajuda");
    expect(html).toContain("Fluxo &lt;A&gt;");
    expect(renderKnowledgeMarkdown(k)).toContain("| cpf | cpf |");
    const docx = await renderKnowledgeDocx(k);
    const zip = await JSZip.loadAsync(docx);
    expect(await zip.file("word/document.xml")!.async("string")).toContain("o frete mínimo é R$ 5,00");
  });
});
