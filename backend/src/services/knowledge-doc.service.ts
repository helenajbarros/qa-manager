import { Document, Packer, Paragraph, HeadingLevel, TextRun, Table, TableRow, TableCell, WidthType } from "docx";
import { prisma } from "../config/db";
import { loadMemory } from "./robot-memory.service";
import { listDocs } from "./docs-reader.service";

/**
 * Documento de regras de negócio e requisitos gerado do que o robô aprendeu no projeto: regras ensinadas ou aceitas,
 * campos e valores, telas públicas, casos de teste e o que foi marcado como falso alarme.
 */
export interface KnowledgeData {
  project: { name: string; baseUrl?: string | null };
  rules: string[];
  publicPaths: string[];
  ignored: string[];
  fields: { key: string; type: string; valid: string[]; invalid: string[] }[];
  cases: { title: string; module: string; steps: { action: string; expected: string }[] }[];
  docs: { filename: string; at: string }[];
  generatedAt: Date;
}

export async function gatherKnowledge(projectId: string): Promise<KnowledgeData> {
  const project: any = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Projeto não encontrado.");
  const mem = await loadMemory(projectId);
  const fieldRows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "field", confirmed: true } }).catch(() => []);
  const cases: any[] = await prisma.testCase.findMany({ where: { projectId, status: { not: "DEPRECATED" }, NOT: { tags: { has: "autopilot" } } }, orderBy: { createdAt: "asc" }, take: 200 }).catch(() => []);
  const docs = await listDocs(projectId).catch(() => []);
  return {
    project: { name: project.name, baseUrl: project.baseUrl },
    rules: mem.rules.map((r) => r.text),
    publicPaths: [...mem.publicPaths],
    ignored: [...mem.ignored.values()].map((i) => i.label),
    fields: fieldRows.map((r) => ({ key: r.name, type: r.data?.type || "text", valid: r.data?.valid || [], invalid: r.data?.invalid || [] })),
    cases: cases.map((c) => ({ title: c.title, module: c.module || "Geral", steps: Array.isArray(c.steps) ? c.steps : [] })),
    docs: docs.map((d) => ({ filename: d.filename, at: d.at })),
    generatedAt: new Date(),
  };
}

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
const date = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR");

export function renderKnowledgeMarkdown(k: KnowledgeData): string {
  const L: string[] = [`# Regras de negócio e requisitos — ${k.project.name}`, "", `${k.project.baseUrl ? `Sistema: ${k.project.baseUrl}  ` : ""}Gerado em ${date(k.generatedAt)} a partir do que foi ensinado ao robô de testes.`, ""];
  L.push("## 1. Regras de negócio", "");
  L.push(...(k.rules.length ? k.rules.map((r, i) => `${i + 1}. ${r}`) : ["_Nenhuma regra registrada ainda._"]), "");
  L.push("## 2. Campos e valores aceitos", "");
  if (k.fields.length) { L.push("| Campo | Tipo | Valores válidos | Valores inválidos |", "|---|---|---|---|"); for (const f of k.fields) L.push(`| ${f.key} | ${f.type} | ${f.valid.join(", ") || "—"} | ${f.invalid.join(", ") || "—"} |`); } else L.push("_Nenhum campo registrado._");
  L.push("", "## 3. Telas públicas (abrem sem login)", "");
  L.push(...(k.publicPaths.length ? k.publicPaths.map((p) => `- ${p}`) : ["_Nenhuma tela marcada como pública._"]), "");
  L.push("## 4. Casos de teste", "");
  if (k.cases.length) for (const c of k.cases) { L.push(`### ${c.title}`, `Módulo: ${c.module}`, ""); c.steps.forEach((s, i) => L.push(`${i + 1}. ${s.action}${s.expected ? ` → **esperado:** ${s.expected}` : ""}`)); L.push(""); } else L.push("_Nenhum caso registrado._", "");
  L.push("## 5. Pontos já avaliados como falso alarme", "");
  L.push(...(k.ignored.length ? k.ignored.map((i) => `- ${i}`) : ["_Nenhum._"]), "");
  if (k.docs.length) L.push("## 6. Documentos usados como fonte", "", ...k.docs.map((d) => `- ${d.filename} (${date(d.at)})`), "");
  L.push("---", "_Documento gerado automaticamente. Regras vindas de documentos ou de observação do robô foram confirmadas por uma pessoa antes de entrarem aqui._");
  return L.join("\n");
}

export function renderKnowledgeHtml(k: KnowledgeData): string {
  const css = `body{font-family:Segoe UI,Arial,sans-serif;color:#1e293b;margin:32px auto;max-width:900px;line-height:1.5}h1{font-size:24px}h2{font-size:17px;margin:26px 0 8px;border-bottom:2px solid #e2e8f0;padding-bottom:4px}h3{font-size:14px;margin:14px 0 4px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}th{background:#f8fafc}.s{color:#64748b;font-size:13px}@media print{body{margin:0}}`;
  const li = (a: string[], empty: string) => (a.length ? `<ol>${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : `<p class="s">${empty}</p>`);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Regras de negócio — ${esc(k.project.name)}</title><style>${css}</style></head><body>
<h1>Regras de negócio e requisitos — ${esc(k.project.name)}</h1>
<p class="s">${k.project.baseUrl ? esc(k.project.baseUrl) + " · " : ""}Gerado em ${date(k.generatedAt)} a partir do que foi ensinado ao robô de testes.</p>
<h2>1. Regras de negócio</h2>${li(k.rules, "Nenhuma regra registrada ainda.")}
<h2>2. Campos e valores aceitos</h2>${k.fields.length ? `<table><thead><tr><th>Campo</th><th>Tipo</th><th>Valores válidos</th><th>Valores inválidos</th></tr></thead><tbody>${k.fields.map((f) => `<tr><td>${esc(f.key)}</td><td>${esc(f.type)}</td><td>${esc(f.valid.join(", ") || "—")}</td><td>${esc(f.invalid.join(", ") || "—")}</td></tr>`).join("")}</tbody></table>` : `<p class="s">Nenhum campo registrado.</p>`}
<h2>3. Telas públicas (abrem sem login)</h2>${li(k.publicPaths, "Nenhuma tela marcada como pública.")}
<h2>4. Casos de teste</h2>${k.cases.length ? k.cases.map((c) => `<h3>${esc(c.title)}</h3><div class="s">Módulo: ${esc(c.module)}</div><ol>${c.steps.map((s) => `<li>${esc(s.action)}${s.expected ? ` → <b>esperado:</b> ${esc(s.expected)}` : ""}</li>`).join("")}</ol>`).join("") : `<p class="s">Nenhum caso registrado.</p>`}
<h2>5. Pontos já avaliados como falso alarme</h2>${li(k.ignored, "Nenhum.")}
${k.docs.length ? `<h2>6. Documentos usados como fonte</h2><ul>${k.docs.map((d) => `<li>${esc(d.filename)} (${date(d.at)})</li>`).join("")}</ul>` : ""}
<p class="s" style="margin-top:28px">Documento gerado automaticamente. Regras vindas de documentos ou de observação do robô foram confirmadas por uma pessoa antes de entrarem aqui.</p>
</body></html>`;
}

export async function renderKnowledgeDocx(k: KnowledgeData): Promise<Buffer> {
  const H = (t: string, level: any = HeadingLevel.HEADING_2) => new Paragraph({ text: t, heading: level, spacing: { before: 240, after: 80 } });
  const P = (t: string, o: { italics?: boolean; bold?: boolean } = {}) => new Paragraph({ children: [new TextRun({ text: t, ...o })], spacing: { after: 60 } });
  const children: (Paragraph | Table)[] = [
    H(`Regras de negócio e requisitos — ${k.project.name}`, HeadingLevel.HEADING_1),
    P(`${k.project.baseUrl ? k.project.baseUrl + " · " : ""}Gerado em ${date(k.generatedAt)} a partir do que foi ensinado ao robô de testes.`, { italics: true }),
    H("1. Regras de negócio"),
    ...(k.rules.length ? k.rules.map((r, i) => P(`${i + 1}. ${r}`)) : [P("Nenhuma regra registrada ainda.", { italics: true })]),
    H("2. Campos e valores aceitos"),
  ];
  if (k.fields.length) {
    const cell = (t: string, bold = false) => new TableCell({ width: { size: 25, type: WidthType.PERCENTAGE }, children: [new Paragraph({ children: [new TextRun({ text: t, bold })] })] });
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: ["Campo", "Tipo", "Valores válidos", "Valores inválidos"].map((h) => cell(h, true)) }), ...k.fields.map((f) => new TableRow({ children: [cell(f.key), cell(f.type), cell(f.valid.join(", ") || "—"), cell(f.invalid.join(", ") || "—")] }))] }));
  } else children.push(P("Nenhum campo registrado.", { italics: true }));
  children.push(H("3. Telas públicas (abrem sem login)"), ...(k.publicPaths.length ? k.publicPaths.map((p) => P(`• ${p}`)) : [P("Nenhuma tela marcada como pública.", { italics: true })]));
  children.push(H("4. Casos de teste"));
  if (k.cases.length) for (const c of k.cases) { children.push(H(c.title, HeadingLevel.HEADING_3), P(`Módulo: ${c.module}`, { italics: true })); c.steps.forEach((s, i) => children.push(P(`${i + 1}. ${s.action}${s.expected ? ` → esperado: ${s.expected}` : ""}`))); }
  else children.push(P("Nenhum caso registrado.", { italics: true }));
  children.push(H("5. Pontos já avaliados como falso alarme"), ...(k.ignored.length ? k.ignored.map((i) => P(`• ${i}`)) : [P("Nenhum.", { italics: true })]));
  if (k.docs.length) children.push(H("6. Documentos usados como fonte"), ...k.docs.map((d) => P(`• ${d.filename} (${date(d.at)})`)));
  children.push(P("Documento gerado automaticamente. Regras vindas de documentos ou de observação do robô foram confirmadas por uma pessoa antes de entrarem aqui.", { italics: true }));
  return Buffer.from(await Packer.toBuffer(new Document({ sections: [{ children }] })));
}
