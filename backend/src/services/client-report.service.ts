import { chromium } from "playwright";

/**
 * Relatório de entrega para o cliente: uma página autocontida (HTML) pronta para imprimir/PDF, em português,
 * com resumo executivo, problemas por prioridade, cobertura, o que foi testado e as limitações.
 */
const esc = (v: unknown): string =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);

export interface ReportInput {
  project: { name: string; baseUrl?: string | null };
  run: { createdAt: Date | string; finishedAt?: Date | string | null; passed: number; failed: number; totalTests: number; pagesFound: number; report: any };
}

const fmtDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

type Level = "Alta" | "Média" | "Baixa";
interface Issue {
  level: Level;
  area: string;
  title: string;
  detail: string;
}

/** Junta tudo o que o robô encontrou numa lista única de problemas, ordenada por prioridade. */
export function collectIssues(report: any): Issue[] {
  const issues: Issue[] = [];
  const lv = (s: string): Level => (s === "alto" ? "Alta" : s === "médio" ? "Média" : "Baixa");
  for (const t of report?.tests || []) {
    if (t.status === "PASSED" || t.category === "ambiente") continue;
    issues.push({ level: t.category === "teste" ? "Baixa" : t.change === "regressao" ? "Alta" : "Média", area: t.module || "Testes", title: t.title, detail: (t.where?.text ? `${t.where.text} ` : "") + String(t.error || "").split("\n")[0].slice(0, 300) + (t.category === "teste" ? " (provável teste desatualizado)" : t.change === "regressao" ? " (regressão: passava antes)" : "") });
  }
  for (const x of report?.intelligence?.smells || []) for (const s of x.smells) issues.push({ level: lv(s.severity), area: "Conteúdo", title: `${x.path} — ${s.message}`, detail: s.evidence });
  for (const x of report?.intelligence?.tables || []) for (const s of x.issues) issues.push({ level: "Média", area: "Tabelas", title: `${x.path} — ${s.message}`, detail: "" });
  for (const x of report?.intelligence?.aiReview || []) for (const s of x.issues) issues.push({ level: lv(s.severity), area: "Revisão por IA", title: `${x.path} — ${s.message}`, detail: s.evidence });
  for (const s of report?.security || []) issues.push({ level: lv(s.severity), area: "Segurança", title: `${s.where} — ${s.message}`, detail: "" });
  for (const s of report?.access?.findings || []) if (s.severity !== "info") issues.push({ level: lv(s.severity), area: "Permissões", title: s.message, detail: "" });
  for (const p of report?.pages || []) for (const e of p.apiErrors || []) issues.push({ level: e.status >= 500 ? "Alta" : "Média", area: "API", title: `${e.method || "GET"} ${e.url} respondeu ${e.status}`, detail: `Tela: ${p.title || p.url}` });
  const order: Record<Level, number> = { Alta: 0, Média: 1, Baixa: 2 };
  const seen = new Set<string>();
  return issues.filter((i) => (seen.has(i.title) ? false : (seen.add(i.title), true))).sort((a, b) => order[a.level] - order[b.level]);
}

export function renderClientReport({ project, run }: ReportInput): string {
  const r = run.report || {};
  const issues = collectIssues(r);
  const count = (l: Level) => issues.filter((i) => i.level === l).length;
  const total = run.totalTests || run.passed + run.failed;
  const pct = total ? Math.round((run.passed / total) * 100) : 0;
  const cov = r.coverage;
  const byType: Record<string, number> = {};
  for (const t of r.tests || []) byType[t.module || "Geral"] = (byType[t.module || "Geral"] || 0) + 1;
  const verdict = count("Alta") ? "Há problemas importantes que precisam de correção." : count("Média") ? "Sem problemas graves, mas há pontos de atenção." : "Nenhum problema relevante encontrado nos testes realizados.";
  const css = `body{font-family:Segoe UI,Arial,sans-serif;color:#1e293b;margin:32px auto;max-width:900px;line-height:1.45}h1{font-size:26px;margin:0}h2{font-size:18px;margin:28px 0 8px;border-bottom:2px solid #e2e8f0;padding-bottom:4px}.sub{color:#64748b;font-size:13px}.cards{display:flex;gap:12px;margin:16px 0}.card{flex:1;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center}.card b{display:block;font-size:26px}.Alta{color:#b91c1c}.Média{color:#b45309}.Baixa{color:#475569}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f8fafc}.small{font-size:12px;color:#64748b}@media print{body{margin:0}h2{break-after:avoid}tr{break-inside:avoid}}`;
  const issueRows = issues.length
    ? issues.slice(0, 80).map((i) => `<tr><td class="${i.level}"><b>${i.level}</b></td><td>${esc(i.area)}</td><td>${esc(i.title)}${i.detail ? `<div class="small">${esc(i.detail)}</div>` : ""}</td></tr>`).join("")
    : `<tr><td colspan="3">Nenhum problema encontrado.</td></tr>`;
  const covRows = cov?.byPage?.length
    ? cov.byPage.slice(0, 25).map((p: any) => `<tr><td>${esc(p.path)}</td><td>${esc(p.title)}</td><td>${p.tests}</td><td>${p.failed}</td><td class="${p.level === "alto" ? "Alta" : p.level === "médio" ? "Média" : "Baixa"}">${esc(p.level)}</td></tr>`).join("")
    : "";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de testes — ${esc(project.name)}</title><style>${css}</style></head><body>
<h1>Relatório de testes</h1>
<div class="sub">${esc(project.name)}${project.baseUrl ? ` · ${esc(project.baseUrl)}` : ""} · Execução em ${fmtDate(run.finishedAt || run.createdAt)}</div>
<h2>Resumo</h2>
<p>${esc(verdict)}</p>
<div class="cards">
<div class="card"><b>${pct}%</b>testes aprovados (${run.passed} de ${total})</div>
<div class="card"><b class="Alta">${count("Alta")}</b>problemas de prioridade alta</div>
<div class="card"><b class="Média">${count("Média")}</b>de prioridade média</div>
<div class="card"><b>${run.pagesFound}</b>telas exploradas${cov ? ` (${cov.percent}% com teste)` : ""}</div>
</div>
<h2>Problemas encontrados</h2>
<table><thead><tr><th>Prioridade</th><th>Área</th><th>Descrição</th></tr></thead><tbody>${issueRows}</tbody></table>
${issues.length > 80 ? `<p class="small">Mostrando os 80 mais importantes de ${issues.length}.</p>` : ""}
${covRows ? `<h2>Cobertura por tela (onde há mais risco)</h2><table><thead><tr><th>Caminho</th><th>Tela</th><th>Testes</th><th>Falhas</th><th>Risco</th></tr></thead><tbody>${covRows}</tbody></table>` : ""}
<h2>O que foi testado</h2>
<p>${Object.entries(byType).map(([k, v]) => `${esc(k)}: ${v}`).join(" · ") || "—"}</p>
<p class="small">Verificações automáticas: navegação por menus, abas e botões seguros, erros de JavaScript e de API, formulários (campos válidos e inválidos), conteúdo da tela (valores quebrados), tabelas (ordenação, busca e paginação), acessibilidade, desempenho${r.security ? ", segurança básica (cabeçalhos, cookies, XSS refletido)" : ""}${r.access ? " e permissões por perfil" : ""}.</p>
${(r.warnings || []).length ? `<h2>Observações</h2><ul>${r.warnings.map((w: string) => `<li class="small">${esc(w)}</li>`).join("")}</ul>` : ""}
<h2>Limitações</h2>
<p class="small">Este relatório vem de testes automatizados e não substitui uma validação humana das regras de negócio. Achados marcados como "provável teste desatualizado" ou vindos da revisão por IA devem ser confirmados antes de virarem correção. Testes que preenchem dados criam registros com o prefixo QA-AUTO (quando a opção "Preencher e avançar" foi usada).</p>
</body></html>`;
}

export async function renderPdf(html: string): Promise<Buffer> {
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, margin: { top: "16mm", bottom: "16mm", left: "12mm", right: "12mm" } }));
  } finally {
    await browser.close().catch(() => {});
  }
}
