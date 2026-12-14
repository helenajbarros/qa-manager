import JSZip from "jszip";
import { prisma } from "../config/db";
import { slug } from "./test-data.service";
import { buildExport, ExportCase, ExportInput, ExportOptions } from "./export";
import { loadFit } from "./client-project.service";
import { ChangeState, diffState, summarize } from "./export/changes";

const SNAP_KIND = "export-snapshot";

/** Estado da última exportação (por formato): usado só para dizer o que há de novo no README. */
async function loadChangeState(projectId: string, framework: string): Promise<ChangeState | null> {
  try {
    const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: SNAP_KIND, name: framework } } });
    const d = row?.data as any;
    return d && d.cases && typeof d.cases === "object" ? (d as ChangeState) : null;
  } catch {
    return null; // sem histórico, a exportação continua
  }
}

async function saveChangeState(projectId: string, framework: string, state: ChangeState): Promise<void> {
  try {
    await prisma.testData.upsert({
      where: { projectId_kind_name: { projectId, kind: SNAP_KIND, name: framework } },
      update: { data: state as any },
      create: { projectId, kind: SNAP_KIND, name: framework, data: state as any, source: "robo", confirmed: true },
    });
  } catch {
    /* nunca derruba a exportação por causa do histórico */
  }
}

/**
 * Exporta os testes do projeto como um projeto independente (roda no VS Code /
 * terminal / CI, sem a plataforma). O formato (Playwright, Cypress, Python),
 * o estilo (simples, Page Object, BDD), o idioma e o que entra no zip são
 * escolhidos em `ExportOptions` — ver services/export/.
 *
 * Senhas nunca vão no zip: ficam no .env (cada pessoa preenche o seu).
 */

export type { ExportCase, ExportInput, ExportOptions };

export interface ExportSelection {
  /** só estes casos (ids) */
  ids?: string[];
  /** só estes módulos (nomes como aparecem na plataforma) */
  modules?: string[];
}

async function loadInput(projectId: string, sel: ExportSelection = {}): Promise<ExportInput> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Projeto não encontrado");
  if (!project.baseUrl) throw new Error("Defina a URL do projeto antes de exportar.");

  // testes de API têm exportação própria (menu API): não entram no projeto de interface
  const where: any = { projectId, isAutomated: true, status: { not: "DEPRECATED" }, automationScript: { not: null }, NOT: { tags: { has: "api" } } };
  if (sel.ids?.length) where.id = { in: sel.ids };
  if (sel.modules?.length) where.module = { in: sel.modules };
  const tcs = await prisma.testCase.findMany({ where, orderBy: { createdAt: "asc" } });
  if (tcs.length === 0) throw new Error("Nenhum teste automatizado para exportar. Rode o Autopilot primeiro.");

  const cases: ExportCase[] = [];
  for (const tc of tcs as any[]) {
    const last = await prisma.execution.findFirst({ where: { testCaseId: tc.id }, orderBy: { executedAt: "desc" } });
    cases.push({
      title: tc.title,
      module: tc.module,
      script: tc.automationScript,
      tags: tc.tags || [],
      lastStatus: last?.status,
      lastError: last?.notes,
    });
  }
  const creds = await prisma.testData.findMany({ where: { projectId, kind: "credential" } });
  const profiles = creds.map((c: any) => ({ profile: c.name, username: c.data?.username || "" }));
  if (project.authUsername && !profiles.some((p: any) => p.profile === "padrao")) profiles.push({ profile: "padrao", username: project.authUsername });
  const run = await prisma.autopilotRun.findFirst({ where: { projectId, status: "COMPLETED" }, orderBy: { createdAt: "desc" } });
  return {
    projectName: project.name,
    baseUrl: project.baseUrl,
    loginUrl: project.authLoginUrl,
    profiles,
    cases,
    report: run
      ? { createdAt: run.createdAt.toISOString(), totalTests: run.totalTests, passed: run.passed, failed: run.failed, regressions: (run.report as any)?.regressions }
      : null,
  };
}

/** Resumo para o painel de exportação: o que existe e o que será incluído. */
export async function previewExport(projectId: string) {
  const input = await loadInput(projectId);
  const byModule = new Map<string, { name: string; count: number; failed: number }>();
  for (const c of input.cases) {
    const name = c.module || "Geral";
    const row = byModule.get(name) || { name, count: 0, failed: 0 };
    row.count++;
    if (c.lastStatus && c.lastStatus !== "PASSED") row.failed++;
    byModule.set(name, row);
  }
  const failed = input.cases.filter((c) => c.lastStatus && c.lastStatus !== "PASSED").length;
  // o que há de novo desde a última exportação, por formato (o painel mostra o do formato escolhido)
  const news: Record<string, ReturnType<typeof summarize>> = {};
  for (const fw of ["playwright", "cypress", "playwright-python", "playwright-java", "selenium-java"]) {
    const st = await loadChangeState(projectId, fw);
    if (st) news[fw] = summarize(st, input.cases);
  }
  return {
    news,
    projectName: input.projectName,
    total: input.cases.length,
    passed: input.cases.length - failed,
    failed,
    modules: [...byModule.values()].sort((a, b) => a.name.localeCompare(b.name)),
    profiles: input.profiles.map((p) => p.profile),
  };
}

export async function buildProjectZip(
  projectId: string,
  opts: ExportSelection & { options?: Partial<ExportOptions>; useFit?: boolean } = {}
): Promise<{ buffer: Buffer; fileName: string; warnings: string[]; total: number; fitted: boolean }> {
  const input = await loadInput(projectId, opts);
  const isJava = ["playwright-java", "selenium-java"].includes(String(opts.options?.framework));
  const fit = opts.useFit !== false ? await loadFit(projectId) : null;
  const applied = isJava && fit?.placement ? fit : null;
  // novidades desde a exportação anterior (só em exportação completa: com seleção de testes não dá para comparar)
  const full = !opts.ids?.length && !opts.modules?.length;
  const fw = String(opts.options?.framework || "playwright");
  let pending: ChangeState | null = null;
  if (full) {
    const prev = await loadChangeState(projectId, fw);
    const { state, entry } = diffState(prev, input.cases);
    pending = state;
    input.changes = entry ? state.history : [{ at: new Date().toISOString(), first: false, total: input.cases.length, added: [], changed: [], removed: [] }, ...state.history];
  }
  const result = await buildExport(input, opts.options || {}, fit);
  if (pending) await saveChangeState(projectId, fw, pending);
  const zip = new JSZip();
  const suffix = { playwright: "playwright", cypress: "cypress", "playwright-python": "pytest", "playwright-java": "playwright-java", "selenium-java": "selenium-java" }[(opts.options?.framework as string) || "playwright"] || "tests";
  const root = `${slug(input.projectName) || "projeto"}-${suffix}`;
  // projeto do cliente: arquivos direto na raiz do zip (extrair por cima do projeto); senão, dentro de uma pasta
  for (const [p, content] of result.files) zip.file(applied ? p : `${root}/${p}`, content);
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, fileName: applied ? `${root}-encaixe.zip` : `${root}.zip`, warnings: result.warnings, total: result.total, fitted: !!applied };
}
