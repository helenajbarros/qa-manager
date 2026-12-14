import { Router } from "express";
import { loadCredentials } from "../services/test-data.service";
import { prisma } from "../config/db";
import { moduleForAiCase } from "../services/ai-case-module";
import { authMiddleware } from "../middleware/auth";
import { startAutopilot, startAutopilotForProfiles, startAutopilotBoth, cancelAutopilot } from "../services/autopilot.service";
import { buildProjectZip, previewExport } from "../services/project-export.service";
import { FRAMEWORKS, normalizeOptions } from "../services/export";
import { libsFor } from "../services/export/versions";
import { clientVersion, adoptClientVersions } from "../services/export/migration";
import { learnClientProject, loadFitInfo, deleteFit } from "../services/client-project.service";
import { normalizeBaseUrl } from "../utils/url";
import { loadMemory, addIgnore, addRule, cleanRuleText, looksLikeQuestion } from "../services/robot-memory.service";
import { listProposals, resolveProposal } from "../services/learning-proposals.service";
import { loadCredentials as loadCreds } from "../services/test-data.service";
import { loadMatrix, saveMatrix } from "../services/permissions.service";
import { loadVisitScreens, saveVisitScreens } from "../services/visit-screens";
import { renderClientReport, renderPdf } from "../services/client-report.service";
import { addChat, listChat, editChat, deleteChat, clearChat } from "../services/chat-history.service";
import { extractText, learnFromDocument, listDocs, deleteDoc } from "../services/docs-reader.service";
import { gatherKnowledge, renderKnowledgeMarkdown, renderKnowledgeHtml, renderKnowledgeDocx } from "../services/knowledge-doc.service";
import { updateRule } from "../services/robot-memory.service";
import { teach } from "../services/chat-teach.service";
import { findProjectByQm, sendKnowledgeToQm, saveQmConfig, getQmConfig, deleteQmConfig, testQmConnection, sendToQaManager, cleanupEvidence, startSendJob, getSendJob, dedupeQmCases, dedupeQmBugs, cleanQaManager, listQmProjects, setQmTarget } from "../services/qa-manager-sync.service";
import { loadEnvKind, saveEnvKind } from "../services/environment";
import { listModules, saveExcluded, loadLinks, saveLinks, loadAutoImpact, saveAutoImpact, loadRegistered, saveRegistered, renameModule, deleteModule } from "../services/retest-scope";
import { storageEnabled, storageProvider, keepDaysAfterClose, testStorage } from "../services/evidence-storage";
import { loadPthiConfig, savePthiConfig, sendToPthi, resetPthiSent } from "../services/pthi-send.service";
import { loadOwn, forgetOwn } from "../services/own-registry.service";
import { setAutoTag, getAutoTag } from "../services/own-data";
import { newWebhookToken } from "../services/autopilot-scheduler.service";
import { isAutomatic, summarizeRun } from "../services/automation-log";

const router = Router();
router.use(authMiddleware);

router.post("/", async (req, res) => {
  const { profile, profiles, scopeCrawl, revisitAll, profileCasesOnly, noWrites, explorer, projectId, maxPages, submitForms, accessibility, performance, responsive, perfBudgetMs, apiOnly, deep, fillAndAdvance, rerunOnly, checkAccess, security, ai, autoTag, editOwn, deleteOwn } = req.body;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    const starter = explorer === "ambos" ? startAutopilotBoth : startAutopilotForProfiles;
    const run = await starter(projectId, { explorer: explorer === "ia" ? "ia" : "robo", maxPages, submitForms, accessibility, performance, responsive: responsive === true, perfBudgetMs, apiOnly, deep: deep === true, scopeCrawl: scopeCrawl === true, revisitAll: revisitAll === true, profileCasesOnly: profileCasesOnly === true, noWrites: noWrites === true, fillAndAdvance: fillAndAdvance === true, autoTag: typeof autoTag === "string" ? autoTag : undefined, editOwn: editOwn === true, deleteOwn: deleteOwn === true, checkAccess: checkAccess === true, security: security === true, ai: ai !== false, rerunOnly: rerunOnly === true, profile: typeof profile === "string" ? profile : undefined }, Array.isArray(profiles) ? profiles.map(String) : []);
    res.status(202).json(run);
  } catch (err: any) {
    res.status(err?.message?.includes("andamento") ? 409 : 400).json({ error: err?.message || "Não foi possível iniciar." });
  }
});

// Etapa 2: repete só os casos que PASSARAM na rodada de conferência, agora gravando de verdade (itens com a tag).
router.post("/:id/send", async (req, res, next) => {
  // "/qa-manager/send" e "/pthi/send" têm rotas próprias: não são ids de rodada
  if (["qa-manager", "pthi"].includes(String(req.params.id))) return next();
  try {
    const run = await prisma.autopilotRun.findUnique({ where: { id: String(req.params.id) } });
    if (!run) return res.status(404).json({ error: "Rodada não encontrada." });
    const rep: any = run.report || {};
    const o: any = run.options || {};
    const ids = [...new Set<string>((rep.tests || []).filter((t: any) => t.status === "PASSED" && t.testCaseId).map((t: any) => String(t.testCaseId)))];
    if (!ids.length) return res.status(400).json({ error: "Nenhum teste passou nesta rodada, então não há o que enviar." });
    const next = await startAutopilot(run.projectId, { rerunOnly: true, onlyCaseIds: ids, profile: o.profile || undefined, autoTag: o.autoTag, noWrites: false, fillAndAdvance: true, submitForms: true, editOwn: req.body?.editOwn === true, deleteOwn: req.body?.deleteOwn === true });
    res.status(202).json({ ...next, sentCases: ids.length });
  } catch (err: any) {
    res.status(err?.message?.includes("andamento") ? 409 : 400).json({ error: err?.message || "Não foi possível enviar." });
  }
});

// Eficácia: robô (regras) x IA, rodada a rodada.
// Achados da IA: a pessoa aprova (vira bug) ou descarta (falso alarme, não volta). Casos novos: aprova (vira caso) ou ignora.
router.post("/:id/ai-finding", async (req, res) => {
  try {
    const run: any = await prisma.autopilotRun.findUnique({ where: { id: req.params.id } });
    if (!run) return res.status(404).json({ error: "Rodada não encontrada." });
    const { fp, action } = req.body || {};
    const f = (run.report?.aiFindings || []).find((x: any) => x.fp === fp);
    if (!f) return res.status(404).json({ error: "Achado não encontrado." });
    if (action === "descartar") {
      await addIgnore(run.projectId, f.fp, `IA juíza: ${f.title} — ${f.verdict?.reason || ""}`);
      return res.json({ ok: true });
    }
    if (action !== "aprovar") return res.status(400).json({ error: "Ação inválida." });
    const v = f.verdict || {};
    // já existe um bug aberto igual? Não duplica: devolve o que já está lá
    const title = `[IA] ${String(f.title).slice(0, 150)}`;
    const dup = await prisma.bug.findFirst({ where: { projectId: run.projectId, title, status: { in: ["OPEN", "IN_PROGRESS", "IN_REVIEW", "REOPENED"] } } });
    if (dup) return res.json({ ok: true, bugId: dup.id, existing: true });
    const bug = await prisma.bug.create({
      data: {
        projectId: run.projectId, testCaseId: f.testCaseId,
        title,
        description: `Achado da IA aprovado por uma pessoa (certeza ${Math.round((v.confidence || 0) * 100)}%).\n\nMotivo: ${v.reason || "-"}\nEvidência na tela: "${v.evidence || "-"}"`,
        expectedResult: "Resultado esperado do caso de teste e regras de negócio.",
        actualResult: v.evidence || v.reason || undefined,
        priority: "MEDIUM", severity: "MINOR", status: "OPEN",
      },
    });
    res.status(201).json({ ok: true, bugId: bug.id });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível registrar." });
  }
});

router.post("/:id/ai-case", async (req, res) => {
  try {
    const run: any = await prisma.autopilotRun.findUnique({ where: { id: req.params.id } });
    if (!run) return res.status(404).json({ error: "Rodada não encontrada." });
    const c = (run.report?.aiCases || [])[Number(req.body?.index)];
    if (!c) return res.status(404).json({ error: "Caso não encontrado." });
    // aceitar a mesma sugestão de novo (ou de outra rodada) não cria cópia
    const same = await prisma.testCase.findFirst({ where: { projectId: run.projectId, title: c.title, tags: { has: "ia-sugerido" }, status: { not: "DEPRECATED" } } });
    if (same) return res.json({ ok: true, testCaseId: same.id, existing: true });
    // vai para o módulo real da tela (não existe módulo "IA"): a origem fica só na tag
    const mods = await prisma.testCase.findMany({ where: { projectId: run.projectId }, select: { module: true }, distinct: ["module"] });
    const moduleName = moduleForAiCase(c, (mods as any[]).map((m) => String(m.module || "")).filter(Boolean));
    const tc = await prisma.testCase.create({ data: { projectId: run.projectId, title: c.title, module: moduleName, type: "FUNCTIONAL", priority: "MEDIUM", status: "READY", steps: c.steps, isAutomated: false, tags: ["ia-sugerido", `ia-${c.kind}`] } });
    res.status(201).json({ ok: true, testCaseId: tc.id });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível criar o caso." });
  }
});

router.post("/cancel", async (req, res) => {
  const projectId = String(req.body?.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const n = await cancelAutopilot(projectId, typeof req.body?.runId === "string" ? req.body.runId : undefined);
  res.json({ ok: true, cancelled: n });
});

router.get("/efficacy", async (req, res) => {
  try {
    const projectId = String(req.query.projectId || "");
    if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
    const runs = await prisma.autopilotRun.findMany({ where: { projectId, status: "COMPLETED" }, orderBy: { createdAt: "desc" }, take: 60 });
    const items = runs
      .map((r: any) => ({ id: r.id, at: r.createdAt, profile: r.report?.profile || null, rerunOnly: !!r.options?.rerunOnly, ...(r.report?.efficacy || {}) }))
      .filter((x: any) => x.explorer && !x.rerunOnly)
      .reverse();
    const agg: Record<string, any> = {};
    for (const x of items) {
      const a = (agg[x.explorer] ||= { explorer: x.explorer, runs: 0, pages: 0, clicks: 0, formsFilled: 0, modals: 0, newScreens: 0, tests: 0, passed: 0, systemFailures: 0, testFailures: 0, envFailures: 0, aiCalls: 0, durationMs: 0 });
      a.runs++;
      for (const k of ["pages", "clicks", "formsFilled", "modals", "newScreens", "tests", "passed", "systemFailures", "testFailures", "envFailures", "aiCalls", "durationMs"]) a[k] += Number(x[k] || 0);
    }
    // por que a IA pode não aparecer: pedidas com "IA" que não entraram na conta
    const asked: any[] = (await prisma.autopilotRun.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 60, select: { status: true, options: true, report: true } })).filter((r: any) => r.options?.explorer === "ia" && !r.options?.rerunOnly);
    const iaDiag = {
      asked: asked.length,
      counted: asked.filter((r: any) => r.status === "COMPLETED" && r.report?.efficacy?.explorer === "ia").length,
      ranAsRobot: asked.filter((r: any) => r.status === "COMPLETED" && r.report?.efficacy?.explorer !== "ia").length,
      cancelled: asked.filter((r: any) => r.status === "CANCELLED").length,
      failed: asked.filter((r: any) => r.status === "FAILED").length,
      running: asked.filter((r: any) => r.status === "RUNNING").length,
    };
    res.json({ runs: items, byExplorer: Object.values(agg), iaDiag });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível calcular." });
  }
});

// Entendimento do sistema: telas, menu, janelas e ligações por perfil + o que mudou ao longo das rodadas.
router.get("/system-map", async (req, res) => {
  try {
    const projectId = String(req.query.projectId || "");
    if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
    // inclui rodadas canceladas que guardaram o que a exploração já tinha aprendido
    const runs = await prisma.autopilotRun.findMany({ where: { projectId, status: { in: ["COMPLETED", "CANCELLED"] } }, orderBy: { createdAt: "desc" }, take: 40 });
    const profiles: Record<string, any> = {};
    let links: any = null;
    const changes: any[] = [];
    for (const r of runs as any[]) {
      const rep = r.report || {};
      if (r.options?.rerunOnly) continue;
      const key = rep.profile || "(padrão)";
      if (!profiles[key] && rep.map) profiles[key] = { profile: key, runId: r.id, at: r.createdAt, menu: rep.map.menu || [], screens: rep.map.pages || [], modals: rep.modals || [] };
      if (!links && rep.links?.links?.length) links = rep.links;
      const n = rep.novelties;
      if (n && (n.newPages?.length || n.removedPages?.length || n.newMenu?.length || n.removedMenu?.length || n.newFields?.length)) {
        changes.push({ at: r.createdAt, profile: key, newPages: n.newPages || [], removedPages: n.removedPages || [], newMenu: n.newMenu || [], removedMenu: n.removedMenu || [], newFields: (n.newFields || []).slice(0, 20) });
      }
    }
    res.json({ profiles: Object.values(profiles), links, changes: changes.slice(0, 30) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível montar o mapa." });
  }
});

router.get("/", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  const runs = await prisma.autopilotRun.findMany({
    where: projectId ? { projectId } : undefined,
    orderBy: { createdAt: "desc" },
    take: 120,
    select: {
      id: true, projectId: true, status: true, phase: true, pagesFound: true, totalTests: true,
      passed: true, failed: true, createdAt: true, finishedAt: true, errorMessage: true, options: true,
    },
  });
  res.json(runs);
});


// "Cole o link e teste": acha (ou cria) o projeto desse endereço e já roda o Autopilot.
router.post("/quick", async (req, res) => {
  let url: string | null;
  try {
    url = normalizeBaseUrl(req.body?.url);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
  if (!url) return res.status(400).json({ error: "Cole o link do sistema que quer testar." });
  const host = new URL(url).hostname;
  if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    return res.status(400).json({
      error: "Dentro do Docker, \"localhost\" é o próprio container. Para testar um sistema rodando no seu computador, use host.docker.internal no lugar (ex.: http://host.docker.internal:3000).",
    });
  }
  let project = await prisma.project.findFirst({ where: { baseUrl: url } });
  if (!project) {
    project = await prisma.project.create({ data: { name: host.replace(/^www\./, ""), baseUrl: url } });
  }
  try {
    const run = await startAutopilot(project.id, { maxPages: req.body?.maxPages, trigger: "manual" });
    res.status(202).json({ projectId: project.id, run, created: true });
  } catch (err: any) {
    res.status(err?.message?.includes("andamento") ? 409 : 400).json({ error: err?.message || "Não foi possível iniciar." });
  }
});

const FREQUENCIES = ["hourly", "daily", "weekly"];

async function scheduleOf(projectId: string) {
  let s = await prisma.autopilotSchedule.findUnique({ where: { projectId } });
  if (!s) s = await prisma.autopilotSchedule.create({ data: { projectId, webhookToken: newWebhookToken() } });
  return s;
}

// Agendamento do projeto (e o link de webhook para chamar no deploy/CI).
router.get("/schedule", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  res.json(await scheduleOf(projectId));
});

// CI/CD: agendamento + link de webhook e as execuções que o robô fez sozinho (agendadas ou disparadas de fora), com o log de cada uma.
router.get("/automation", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const schedule = await scheduleOf(projectId);
  const recent = await prisma.autopilotRun.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 200 });
  const picked = recent.filter((r: any) => isAutomatic(r)).slice(0, 30);
  const bugRows: any[] = picked.length
    ? await prisma.bug.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 500, select: { id: true, title: true, severity: true, status: true, investigationData: true } })
    : [];
  const runs = picked.map((r: any) => ({
    ...summarizeRun(r),
    bugs: bugRows
      .filter((b) => (b.investigationData as any)?.origem?.runId === r.id)
      .map((b) => ({ id: b.id, title: b.title, severity: b.severity, status: b.status })),
  }));
  res.json({
    schedule: { enabled: schedule.enabled, frequency: schedule.frequency, hour: schedule.hour, weekday: schedule.weekday, lastRunAt: schedule.lastRunAt, webhookToken: schedule.webhookToken },
    runs,
  });
});

router.put("/schedule", async (req, res) => {
  const { projectId, enabled, frequency, hour, weekday, rotateToken } = req.body;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  if (frequency !== undefined && !FREQUENCIES.includes(frequency)) return res.status(400).json({ error: "Frequência inválida." });
  const current = await scheduleOf(projectId);
  const data: any = {};
  if (enabled !== undefined) data.enabled = !!enabled;
  if (frequency !== undefined) data.frequency = frequency;
  if (hour !== undefined) data.hour = Math.min(23, Math.max(0, Math.round(Number(hour)) || 0));
  if (weekday !== undefined) data.weekday = Math.min(6, Math.max(0, Math.round(Number(weekday)) || 0));
  if (rotateToken) data.webhookToken = newWebhookToken();
  // ao ligar, conta "a partir de agora": não dispara na hora só porque o horário de hoje já passou
  if (data.enabled === true && !current.enabled) data.lastRunAt = new Date();
  res.json(await prisma.autopilotSchedule.update({ where: { id: current.id }, data }));
});

// Bibliotecas e versões do projeto exportado (padrão, sugestões e o que o projeto do cliente usa hoje).
router.get("/export/libs", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  const opts = normalizeOptions({ framework: req.query.framework, style: req.query.style, runner: req.query.runner });
  const info = projectId ? await loadFitInfo(projectId) : null;
  const adopted = info ? adoptClientVersions(opts, info.fit) : {};
  res.json({
    libs: libsFor(opts).map(({ lib }) => ({ id: lib.id, label: lib.label, eco: lib.eco, def: adopted[lib.id] || lib.def, suggest: lib.suggest, client: info ? clientVersion(info.fit, lib) || null : null, adopted: !!adopted[lib.id] })),
  });
});

// Opções disponíveis no painel de exportação (frameworks, estilos).
router.get("/export/options", (_req, res) => res.json({ frameworks: FRAMEWORKS }));

// O que existe para exportar (módulos, aprovados/falhos, perfis).
router.get("/export/preview", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    res.json(await previewExport(projectId));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível ler os testes." });
  }
});

// Baixa o projeto com as opções escolhidas (framework, estilo, idioma, o que incluir…).
router.post("/export", async (req, res) => {
  const { projectId, ids, modules, options, useFit } = req.body || {};
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    const { buffer, fileName, warnings, total, fitted } = await buildProjectZip(String(projectId), {
      ids: Array.isArray(ids) ? ids : undefined,
      modules: Array.isArray(modules) ? modules : undefined,
      options,
      useFit: useFit !== false,
    });
    res.setHeader("X-Export-Fitted", fitted ? "1" : "0");
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("X-Export-Total", String(total));
    res.setHeader("X-Export-Warnings", String(warnings.length));
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-Export-Total, X-Export-Warnings, X-Export-Fitted");
    res.send(buffer);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível exportar." });
  }
});

// Projeto de testes do cliente: o robô lê as convenções (Maven/Gradle, JUnit/TestNG, Cucumber, pacotes…)
// e a exportação Java passa a se encaixar nele.
// ---- Escopo do reteste: quais módulos podem ser retestados em cada projeto ----
router.get("/profiles", async (req, res) => {
  try {
    const pid = await qmProject(req.query.projectId);
    const project = await prisma.project.findUnique({ where: { id: pid } });
    const creds = await loadCreds(project as any);
    res.json({ profiles: creds.filter((c) => c.profile !== "api" && c.username).map((c) => c.profile) });
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/permissions", async (req, res) => {
  try {
    const pid = await qmProject(req.query.projectId);
    const project = await prisma.project.findUnique({ where: { id: pid } });
    const creds = await loadCredentials(project as any);
    res.json({ matrix: await loadMatrix(pid), profiles: creds.filter((c) => c.profile !== "api").map((c) => c.profile) });
  } catch (err) {
    qmFail(res, err);
  }
});
router.put("/permissions", async (req, res) => {
  try {
    res.json({ matrix: await saveMatrix(await qmProject(req.body?.projectId), req.body?.matrix) });
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/visit-screens", async (req, res) => {
  try {
    res.json({ items: await loadVisitScreens(await qmProject(req.query.projectId)) });
  } catch (err) {
    qmFail(res, err);
  }
});
router.put("/visit-screens", async (req, res) => {
  try {
    res.json({ items: await saveVisitScreens(await qmProject(req.body?.projectId), req.body?.items) });
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/scope", async (req, res) => {
  try {
    const pid = await qmProject(req.query.projectId);
    res.json({ modules: await listModules(pid), links: await loadLinks(pid), autoImpact: await loadAutoImpact(pid), registered: await loadRegistered(pid) });
  } catch (err) {
    res.status(400).json({ error: String((err as any)?.message || err).slice(0, 300) });
  }
});
router.put("/scope", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    if (req.body?.excluded !== undefined) await saveExcluded(pid, req.body.excluded);
    if (req.body?.links !== undefined) await saveLinks(pid, req.body.links);
    if (req.body?.autoImpact !== undefined) await saveAutoImpact(pid, req.body.autoImpact);
    if (req.body?.registered !== undefined) await saveRegistered(pid, req.body.registered);
    res.json({ modules: await listModules(pid), links: await loadLinks(pid), autoImpact: await loadAutoImpact(pid), registered: await loadRegistered(pid) });
  } catch (err) {
    res.status(400).json({ error: String((err as any)?.message || err).slice(0, 300) });
  }
});

router.post("/scope/rename", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    await renameModule(pid, req.body?.from, req.body?.to);
    res.json({ modules: await listModules(pid), links: await loadLinks(pid), autoImpact: await loadAutoImpact(pid), registered: await loadRegistered(pid) });
  } catch (err) {
    res.status(400).json({ error: String((err as any)?.message || err).slice(0, 300) });
  }
});
router.post("/scope/delete-module", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    await deleteModule(pid, req.body?.name);
    res.json({ modules: await listModules(pid), links: await loadLinks(pid), autoImpact: await loadAutoImpact(pid), registered: await loadRegistered(pid) });
  } catch (err) {
    res.status(400).json({ error: String((err as any)?.message || err).slice(0, 300) });
  }
});

// ---- Tipo de ambiente do projeto (homologação/teste × produção): decide se o robô pode criar dados ----
router.get("/environment", async (req, res) => {
  try {
    res.json({ kind: await loadEnvKind(await qmProject(req.query.projectId)) });
  } catch (err) {
    res.status(400).json({ error: String((err as any)?.message || err).slice(0, 300) });
  }
});
router.put("/environment", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    res.json({ kind: await saveEnvKind(pid, req.body?.kind) });
  } catch (err) {
    res.status(400).json({ error: String((err as any)?.message || err).slice(0, 300) });
  }
});

// ---- QA Manager: enviar o que o robô gerou (projeto, casos, ciclo, bugs) e limpar só o que ele enviou ----
const qmProject = async (id: unknown) => {
  const pid = String(id || "");
  if (!pid) throw new Error("projectId é obrigatório");
  const p = await prisma.project.findUnique({ where: { id: pid } });
  if (!p) throw new Error("Projeto não encontrado");
  return pid;
};
const qmFail = (res: any, err: any) => res.status(400).json({ error: String(err?.message || err).slice(0, 300) });

router.get("/qa-manager", async (req, res) => {
  try {
    res.json((await getQmConfig(await qmProject(req.query.projectId))) || null);
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/qa-manager", async (req, res) => {
  try {
    const { apiUrl, email, password } = req.body || {};
    await saveQmConfig(await qmProject(req.body?.projectId), { apiUrl, email, password });
    res.json(await getQmConfig(String(req.body.projectId)));
  } catch (err) {
    qmFail(res, err);
  }
});
// Apagar rodadas antigas do histórico (só o registro da rodada; não mexe no sistema testado, no QA Manager nem nos bugs).
router.post("/runs/cleanup", async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || "");
    if (!projectId) return res.status(400).json({ error: "Informe o projeto." });
    const keep = Math.max(0, Math.floor(Number(req.body?.keepLast ?? 5)));
    const all = await prisma.autopilotRun.findMany({ where: { projectId, status: { not: "RUNNING" } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    const ids = all.slice(keep).map((r: { id: string }) => r.id);
    const r = await prisma.autopilotRun.deleteMany({ where: { id: { in: ids } } });
    res.json({ deleted: r.count });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível apagar." });
  }
});
router.delete("/runs/:id", async (req, res) => {
  try {
    const run = await prisma.autopilotRun.findUnique({ where: { id: String(req.params.id) } });
    if (!run) return res.status(404).json({ error: "Rodada não encontrada." });
    if (run.status === "RUNNING") return res.status(409).json({ error: "Esta rodada está rodando. Cancele antes de apagar." });
    await prisma.autopilotRun.delete({ where: { id: run.id } });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível apagar." });
  }
});
router.delete("/qa-manager", async (req, res) => {
  try {
    await deleteQmConfig(await qmProject(req.query.projectId));
    res.status(204).end();
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/qa-manager/test", async (req, res) => {
  try {
    await testQmConnection(await qmProject(req.body?.projectId));
    res.json({ ok: true });
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/qa-manager/send", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    setAutoTag(req.body?.tag);
    res.status(202).json(startSendJob(pid, typeof req.body?.runId === "string" ? req.body.runId : undefined, req.body?.onlyNew === true, ["initial", "retest"].includes(req.body?.mode) ? req.body.mode : "auto"));
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/evidence/status", (_req, res) => {
  res.json({ enabled: storageEnabled(), provider: storageProvider(), keepDays: keepDaysAfterClose() });
});
router.post("/evidence/test", async (_req, res) => {
  res.json(await testStorage());
});
router.post("/evidence/cleanup", async (req, res) => {
  try {
    res.json(await cleanupEvidence(await qmProject(req.body?.projectId)));
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/qa-manager/match", async (req, res) => {
  try {
    const n = Number(req.query.qmId);
    res.json(await findProjectByQm(Number.isFinite(n) && n > 0 ? n : undefined, String(req.query.name || "").slice(0, 120)));
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/qa-manager/knowledge", async (req, res) => {
  try {
    const r = await sendKnowledgeToQm(await qmProject(req.body?.projectId));
    res.json({ ok: true, ...r });
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/qa-manager/send/status", async (req, res) => {
  try {
    res.json(getSendJob(await qmProject(String(req.query.projectId || ""))));
  } catch (err) {
    qmFail(res, err);
  }
});
router.get("/own-items", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  res.json({ tag: getAutoTag(), items: await loadOwn(projectId) });
});
router.delete("/own-items", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  await forgetOwn(projectId);
  res.json({ ok: true });
});
router.post("/qa-manager/dedupe", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    setAutoTag(req.body?.tag);
    res.json(await dedupeQmCases(pid, getAutoTag(), req.body?.apply === true));
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/qa-manager/dedupe-bugs", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    setAutoTag(req.body?.tag);
    res.json(await dedupeQmBugs(pid, getAutoTag(), req.body?.apply === true));
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/qa-manager/clean", async (req, res) => {
  try {
    res.json(await cleanQaManager(await qmProject(req.body?.projectId), { bugs: req.body?.bugs, cycles: req.body?.cycles, cases: req.body?.cases }));
  } catch (err) {
    qmFail(res, err);
  }
});

// ---- Enviar os casos para a tela de cenários do próprio PTHI ----
router.get("/pthi/config", async (req, res) => {
  try {
    res.json(await loadPthiConfig(await qmProject(req.query.projectId)));
  } catch (err) {
    qmFail(res, err);
  }
});
router.put("/pthi/config", async (req, res) => {
  try {
    res.json(await savePthiConfig(await qmProject(req.body?.projectId), { screenUrl: req.body?.screenUrl, includeAuto: req.body?.includeAuto, profile: req.body?.profile }));
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/pthi/send", async (req, res) => {
  try {
    const pid = await qmProject(req.body?.projectId);
    if (req.body?.screenUrl !== undefined || req.body?.includeAuto !== undefined || req.body?.profile !== undefined) await savePthiConfig(pid, { screenUrl: req.body.screenUrl, includeAuto: req.body.includeAuto, profile: req.body.profile });
    res.json(await sendToPthi(pid, { dryRun: req.body?.dryRun === true, tag: typeof req.body?.tag === "string" ? req.body.tag : undefined }));
  } catch (err) {
    qmFail(res, err);
  }
});
router.post("/pthi/reset", async (req, res) => {
  try {
    await resetPthiSent(await qmProject(req.body?.projectId));
    res.json({ ok: true });
  } catch (err) {
    qmFail(res, err);
  }
});
// ---- QA Manager: escolher um projeto que já existe (ex.: o do PTHI) ----
router.get("/qa-manager/projects", async (req, res) => {
  try {
    res.json(await listQmProjects(await qmProject(req.query.projectId)));
  } catch (err) {
    qmFail(res, err);
  }
});
router.put("/qa-manager/target", async (req, res) => {
  try {
    const t = req.body?.target;
    await setQmTarget(await qmProject(req.body?.projectId), t && t.id ? { id: Number(t.id), name: String(t.name || "") } : null);
    res.json({ ok: true });
  } catch (err) {
    qmFail(res, err);
  }
});

router.post("/client-project", async (req, res) => {
  const { projectId, filename, contentBase64 } = req.body || {};
  if (!projectId || typeof contentBase64 !== "string" || !contentBase64) return res.status(400).json({ error: "Envie o projeto do cliente em .zip." });
  try {
    const fit = await learnClientProject(String(projectId), String(filename || "projeto.zip"), Buffer.from(contentBase64, "base64"));
    res.status(201).json({ fit, filename: String(filename || "projeto.zip") });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não consegui ler o projeto." });
  }
});

router.get("/client-project", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  res.json((await loadFitInfo(projectId)) || null);
});

router.delete("/client-project", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  await deleteFit(projectId);
  res.status(204).send();
});

// Atalho: projeto Playwright com as opções padrão.
router.get("/export", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    const { buffer, fileName } = await buildProjectZip(projectId);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível exportar." });
  }
});

// Memória do robô: "falso alarme" (some das próximas rodadas) e regras de negócio (a IA usa para julgar).
router.get("/memory", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const m = await loadMemory(projectId);
  res.json({ ignored: [...m.ignored].map(([fp, v]) => ({ id: v.id, fp, label: v.label })), rules: m.rules, proposals: await listProposals(projectId), publicPaths: m.publicList });
});

router.post("/memory/ignore", async (req, res) => {
  const { projectId, fp, label } = req.body;
  if (!projectId || !fp || typeof fp !== "string") return res.status(400).json({ error: "Informe projectId e fp." });
  await addIgnore(projectId, fp, String(label || fp));
  res.status(201).json({ ok: true });
});

router.post("/memory/rules", async (req, res) => {
  const { projectId, text } = req.body;
  if (!projectId || typeof text !== "string" || cleanRuleText(text).length < 5) return res.status(400).json({ error: "Escreva a regra (mínimo 5 caracteres)." });
  if (looksLikeQuestion(text)) return res.status(400).json({ error: "Isso parece uma pergunta. Use o chat \"Ensinar o robô\" para perguntar; aqui vai só a regra, ex.: o desconto máximo é 10%." });
  await addRule(projectId, text);
  res.status(201).json({ ok: true });
});

router.post("/memory/proposals/:id/:decision", async (req, res) => {
  const { projectId } = req.body;
  const decision = req.params.decision;
  if (!projectId || !["accept", "reject"].includes(decision)) return res.status(400).json({ error: "Informe projectId e accept/reject." });
  const ok = await resolveProposal(projectId, req.params.id, decision === "accept");
  res.status(ok ? 200 : 404).json({ ok });
});

router.get("/chat/history", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  res.json(await listChat(projectId));
});

router.post("/chat", async (req, res) => {
  const { projectId, message } = req.body;
  if (!projectId || typeof message !== "string" || !message.trim()) return res.status(400).json({ error: "Informe projectId e message." });
  try {
    const user = await addChat(projectId, "eu", message.slice(0, 800));
    const out = await teach(projectId, message.slice(0, 800));
    const bot = await addChat(projectId, "robo", out.reply);
    res.json({ ...out, messages: [user, bot] });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não consegui processar." });
  }
});

router.put("/chat/history/:id", async (req, res) => {
  const { projectId, text } = req.body;
  if (!projectId || typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "Informe projectId e text." });
  res.json({ ok: await editChat(projectId, req.params.id, text) });
});

router.delete("/chat/history/:id", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  await deleteChat(projectId, req.params.id);
  res.status(204).send();
});

router.delete("/chat/history", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  await clearChat(projectId);
  res.status(204).send();
});

router.put("/memory/rules/:id", async (req, res) => {
  const { projectId, text } = req.body;
  if (!projectId || typeof text !== "string" || cleanRuleText(text).length < 5) return res.status(400).json({ error: "Escreva a regra (mínimo 5 caracteres)." });
  if (looksLikeQuestion(text)) return res.status(400).json({ error: "Isso parece uma pergunta, não uma regra." });
  const ok = await updateRule(projectId, req.params.id, text);
  res.status(ok ? 200 : 404).json({ ok });
});

// Documentos: o robô lê e PROPÕE regras e casos (aparecem em Sugestões).
router.post("/docs", async (req, res) => {
  const { projectId, filename, contentBase64, text } = req.body;
  if (!projectId || typeof filename !== "string") return res.status(400).json({ error: "Informe projectId e filename." });
  try {
    const content = typeof text === "string" && text.trim() ? text : await extractText(filename, Buffer.from(String(contentBase64 || ""), "base64"));
    if (content.trim().length < 20) return res.status(400).json({ error: "Não encontrei texto neste documento (se for um PDF escaneado, ele precisa de OCR)." });
    res.status(201).json(await learnFromDocument(projectId, filename.slice(0, 120), content));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não consegui ler o documento." });
  }
});

router.get("/docs", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  res.json(await listDocs(projectId));
});

router.delete("/docs/:id", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  await deleteDoc(projectId, req.params.id);
  res.status(204).send();
});

// Documento de regras de negócio e requisitos gerado do que o robô aprendeu.
router.get("/knowledge-doc", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  const format = String(req.query.format || "html");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    const k = await gatherKnowledge(projectId);
    const safe = k.project.name.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase() || "projeto";
    const send = (type: string, ext: string, body: string | Buffer) => {
      res.setHeader("Content-Type", type);
      res.setHeader("Content-Disposition", `attachment; filename="regras-${safe}.${ext}"`);
      res.send(body);
    };
    if (format === "md") return send("text/markdown; charset=utf-8", "md", renderKnowledgeMarkdown(k));
    if (format === "docx") return send("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx", await renderKnowledgeDocx(k));
    if (format === "pdf") return send("application/pdf", "pdf", await renderPdf(renderKnowledgeHtml(k)));
    return send("text/html; charset=utf-8", "html", renderKnowledgeHtml(k));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não consegui gerar o documento." });
  }
});

router.delete("/memory/:id", async (req, res) => {
  await prisma.testData.deleteMany({ where: { id: req.params.id, kind: "memory" } });
  res.status(204).send();
});

// Relatório de entrega para o cliente (HTML ou PDF).
router.get("/:id/report", async (req, res) => {
  const run = await prisma.autopilotRun.findUnique({ where: { id: req.params.id } });
  if (!run || !run.report) return res.status(404).json({ error: "Rodada não encontrada ou ainda sem relatório." });
  const project = await prisma.project.findUnique({ where: { id: run.projectId } });
  const html = renderClientReport({ project: { name: project?.name || "Projeto", baseUrl: project?.baseUrl }, run: run as any });
  const safe = (project?.name || "projeto").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
  try {
    if (req.query.format === "pdf") {
      const pdf = await renderPdf(html);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="relatorio-${safe}.pdf"`);
      return res.send(pdf);
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="relatorio-${safe}.html"`);
    res.send(html);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Não foi possível gerar o relatório." });
  }
});

router.get("/:id", async (req, res) => {
  const run = await prisma.autopilotRun.findUnique({ where: { id: req.params.id } });
  if (!run) return res.status(404).json({ error: "Rodada não encontrada" });
  res.json(run);
});

export default router;

/**
 * Webhook para deploy/CI — SEM login (quem sabe o token pode disparar uma rodada):
 *   curl -X POST https://SEU-SERVIDOR/hooks/autopilot/<token>
 * Só dispara; não devolve nenhum dado do projeto.
 */
export const autopilotHookRouter = Router();
autopilotHookRouter.post("/:token", async (req, res) => {
  const schedule = await prisma.autopilotSchedule.findUnique({ where: { webhookToken: req.params.token } });
  if (!schedule) return res.status(404).json({ error: "Webhook inválido." });
  try {
    await startAutopilot(schedule.projectId, { trigger: "webhook" });
    res.status(202).json({ ok: true });
  } catch (err: any) {
    res.status(err?.message?.includes("andamento") ? 409 : 400).json({ error: err?.message || "Não foi possível iniciar." });
  }
});
