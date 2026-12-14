import { specHostMismatch } from "./spec-host";
import { loadEnvKind, writesAllowed } from "./environment";
import { loadExcluded, loadRegistered, loadAliases, loadLinks, loadAutoImpact, applyScope } from "./retest-scope";
import { buildGraph, changedModules, analyzeImpact, impactMessage, effectiveExcluded, ImpactItem } from "./impact";
import { reportDeleteFailures } from "./own-data-bugs";
import { markAutomaticBugs } from "./automation-tag";
import { moduleOf, relativePath, basePathOf, inferModule } from "./autopilot-generator.service";
import { moduleForAiCase } from "./ai-case-module";
import { prisma } from "../config/db";
import { executionQueue } from "../config/queue";
import { loadMatrix, checkPermissions, PermissionsReport } from "./permissions.service";
import { reportPermissionFindings } from "./permission-bugs";
import { orderLevels } from "./case-order";
import { planPage, suggestFill, prioritizeCases, selectLearnable } from "./ai-explorer";
import { buildSystemLinks } from "./system-links.service";
import { authForProfile, profileFromText } from "./test-data.service";
import { loadVisitScreens, splitVisit } from "./visit-screens";
import { extractNavHints } from "./case-guide";
import { describeWhere } from "./failure-where";
import { judgeCase, loadFinalText, textHash, Verdict } from "./ai-judge";
import { proposeNewCases, NewCase } from "./ai-casegen";
import { loadVerdicts, saveVerdict } from "./verdict-memory";
import { orderForCrud } from "./crud-order";
import { runExploratoryCrawl, cleanupOwnData, FormSpec, PageFinding } from "./exploratory.service";
import { sanitizeTag, setAutoTag, getAutoTag } from "./own-data";
import { generateApiTests, apiTestToGenerated, generateApiCycles } from "./api-generator.service";
import { contextOf } from "./api-project.service";
import { enrichBugImpact } from "./bug-impact";
import { recordOwn, loadOwn } from "./own-registry.service";
import { generateForPage, generateLoginTests, GeneratedTest, GenContext } from "./autopilot-generator.service";
import { fieldKey, getProjectAuth, inferFieldType, saveAcceptedValues, learn, loadCredentials, loadRules, LearnedObservation } from "./test-data.service";
import { stripTrailingSlash } from "../utils/url";
import { learnFromTestCases, generateVariations } from "./case-learning.service";
import { notifySlack } from "./integrations.service";
import { buildKnowledge, compileCase, stepsHash, CompileNote } from "./case-compiler.service";
import { loadMemory, applyMemory, fingerprint } from "./robot-memory.service";
import { extractMeasures, mergeObservations, loadObservations, saveObservations, proposalsFromObservations, proposalsFromAccess, saveProposals } from "./learning-proposals.service";
import { checkRules } from "./rules-engine";
import { casesFromFlows } from "./flow-cases";
import { findSmells } from "./screen-smells";
import { reviewScreens, proposeCases, rewriteSteps, ScreenReview } from "./ai-insights.service";
import { hasLLM } from "./ai-provider";
import { runSecurityChecks, SecurityFinding } from "./security-checks.service";
import { probeAccess, compareAccess, AccessReport } from "./access-matrix.service";
import { computeCoverage } from "./coverage";
import { classifyFailure } from "./failure-classifier";
import { buildMap, diffMaps, hasNovelties } from "./system-map";

/**
 * Agente Autopilot: você aponta para um projeto e ele
 *   1) entra e explora o sistema,
 *   2) aprende os campos (sugestões na Massa de dados),
 *   3) gera os testes (reaproveitando os da rodada anterior — mesma página = mesmo teste),
 *   4) executa tudo na fila (com vídeo/prints) e
 *   5) entrega um relatório comparando com a rodada anterior (regressões, corrigidos, novos, obsoletos).
 */

export interface AutopilotOptions {
  /** tipos de teste gerados (padrão: todos). false = não gera: telas que carregam/conteúdo/tabela, formulários, login */
  genLoad?: boolean;
  genForms?: boolean;
  genLogin?: boolean;
  /** rodar COMO este perfil (Massa de dados): crawl, testes gerados e casos entram com o login dele; vazio = login padrão */
  profile?: string;
  /** posição desta rodada numa sequência de perfis (ex.: 2 de 3) */
  sequence?: { index: number; total: number };
  maxPages?: number;
  submitForms?: boolean;
  /** reexecutar também os testes que você gravou/criou (padrão: sim) */
  includeRecorded?: boolean;
  /** testa permissões: abre as telas descobertas com cada perfil e sem login */
  checkAccess?: boolean;
  /** verificações de segurança básicas e não destrutivas (cabeçalhos, cookies, XSS refletido) */
  security?: boolean;
  /** usa a IA (se houver chave) para revisar telas, sugerir casos e reescrever passos que o robô não entendeu */
  ai?: boolean;
  /** verificar acessibilidade (axe) em cada página (padrão: sim) */
  accessibility?: boolean;
  /** medir tempo de carregamento de cada página (padrão: sim) */
  performance?: boolean;
  /** testar também em celular e tablet (rolagem horizontal, elementos cortados, alvos de toque) */
  responsive?: boolean;
  /** limite de carregamento em ms (padrão 4000) */
  perfBudgetMs?: number;
  /** só testar a API (contrato OpenAPI importado), sem explorar a interface */
  apiOnly?: boolean;
  /** explorar e testar só os módulos marcados em "Módulos para retestar" (rodada curta, sem varrer o resto) */
  scopeCrawl?: boolean;
  /** volta a explorar tudo desde o início (padrão: começa pelas telas que as rodadas anteriores ainda não conheciam) */
  revisitAll?: boolean;
  /** só executa os casos cuja pré-condição pede o perfil escolhido ("Usuário logado como X") */
  profileCasesOnly?: boolean;
  /** quem explora e escolhe o que testar: o robô (regras), a IA, ou os dois em rodadas separadas para comparar */
  explorer?: "robo" | "ia" | "ambos";
  /** rodada de conferência: o que o teste tentar gravar no sistema (POST/PUT/PATCH/DELETE) é bloqueado e simulado */
  noWrites?: boolean;
  /** só executa estes casos (usado em "Enviar ao sistema": os que passaram na conferência) */
  onlyCaseIds?: string[];
  /** regressão completa: clica em menus, abas e botões seguros, descobre telas de SPA e acusa erros de API */
  deep?: boolean;
  /** preenche campos e clica em Avançar/Próximo/Continuar/Salvar/Enviar (cria dados de teste com prefixo QA-AUTO; só em homologação) */
  fillAndAdvance?: boolean;
  /** tag que identifica o que o robô cria no sistema testado (padrão QA-AUTO) */
  autoTag?: string;
  /** edita, nos itens que levam a tag, um campo de texto (só o que o robô criou) */
  editOwn?: boolean;
  /** apaga, no fim da rodada, só os itens que levam a tag (só o que o robô criou) */
  deleteOwn?: boolean;
  /** só reexecuta os testes que já estão salvos no projeto (sem explorar nem gerar de novo) */
  rerunOnly?: boolean;
  trigger?: "manual" | "agendado" | "webhook";
  /** rodada automática que teria criado dados, mas o endereço não parece de homologação (preenchido pelo sistema) */
  writesBlocked?: boolean;
}

const KEY_TAG = "ap-key:";
/** no máximo isto de reescritas de passos por IA em uma rodada (cada uma é uma chamada paga) */
const MAX_AI_REWRITES = 40;
const EXECUTION_WAIT_MS = 25 * 60 * 1000;
/** Tempo para esperar os testes: cresce com a quantidade (≈ 20 s por teste dividido pela concorrência), de 25 min a 4 h. */
export function executionWaitMs(count: number, concurrency = Number(process.env.EXECUTION_CONCURRENCY) || 2): number {
  const est = (Math.max(0, count) * 20_000 * 1.5) / Math.max(1, concurrency);
  return Math.min(4 * 60 * 60 * 1000, Math.max(EXECUTION_WAIT_MS, Math.round(est)));
}

export async function startAutopilot(projectId: string, options: AutopilotOptions = {}) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Projeto não encontrado");
  const spec = options.apiOnly ? await prisma.apiSpec.findUnique({ where: { projectId } }) : null;
  const startBase = project.baseUrl || (spec ? spec.baseUrl : "");
  if (!startBase) throw new Error("Defina a URL do projeto (Projetos → Editar) antes de rodar o Autopilot.");
  const running = await prisma.autopilotRun.findFirst({ where: { projectId, status: "RUNNING" } });
  if (running) throw new Error("Já existe uma rodada do Autopilot em andamento neste projeto.");

  // Rodadas agendadas/por webhook repetem a configuração da última rodada (ex.: regressão completa)
  const merged: AutopilotOptions = { ...options };
  if (options.trigger === "agendado" || options.trigger === "webhook") {
    const last = await prisma.autopilotRun.findFirst({ where: { projectId }, orderBy: { createdAt: "desc" } }).catch(() => null);
    const lo = ((last?.options as any) || {}) as AutopilotOptions;
    for (const k of ["maxPages", "submitForms", "includeRecorded", "accessibility", "performance", "responsive", "perfBudgetMs", "apiOnly", "deep", "scopeCrawl", "revisitAll", "profileCasesOnly", "explorer", "noWrites", "fillAndAdvance", "autoTag", "editOwn", "deleteOwn", "checkAccess", "security", "ai", "genLoad", "genForms", "genLogin"] as const) {
      if ((merged as any)[k] === undefined && (lo as any)[k] !== undefined) (merged as any)[k] = (lo as any)[k];
    }
  }

  // criar/editar/apagar dados depende do tipo de ambiente escolhido no projeto (produção nunca; teste sim; auto: ver endereço)
  const envKind = await loadEnvKind(projectId).catch(() => "auto" as const);
  if ((merged.fillAndAdvance || merged.submitForms || merged.editOwn || merged.deleteOwn) && !writesAllowed(envKind, merged.trigger, startBase)) {
    merged.fillAndAdvance = false;
    merged.submitForms = false;
    merged.editOwn = false;
    merged.deleteOwn = false;
    merged.writesBlocked = true;
  }

  if (merged.noWrites) {
    // conferência: preenche e avança normalmente (gravações são bloqueadas na rede); só não edita nem apaga o que existe
    merged.editOwn = false;
    merged.deleteOwn = false;
  }

  const run = await prisma.autopilotRun.create({
    data: {
      projectId,
      status: "RUNNING",
      phase: "Iniciando…",
      startUrl: stripTrailingSlash(startBase),
      options: {
        maxPages: clamp(merged.maxPages, 1, 80, merged.deep ? 40 : 10),
        submitForms: !!merged.submitForms,
        includeRecorded: merged.includeRecorded !== false,
        accessibility: merged.accessibility !== false,
        performance: merged.performance !== false,
        responsive: !!merged.responsive,
        perfBudgetMs: clamp(merged.perfBudgetMs, 500, 60000, 4000),
        apiOnly: !!merged.apiOnly,
        deep: !!merged.deep,
        profile: String(merged.profile || "").slice(0, 60),
        sequence: merged.sequence || undefined,
        fillAndAdvance: !!merged.fillAndAdvance,
        autoTag: sanitizeTag(merged.autoTag),
        editOwn: !!merged.editOwn,
        deleteOwn: !!merged.deleteOwn,
        writesBlocked: !!merged.writesBlocked,
        scopeCrawl: !!merged.scopeCrawl,
        revisitAll: !!merged.revisitAll,
        profileCasesOnly: !!merged.profileCasesOnly,
        noWrites: !!merged.noWrites,
        explorer: merged.explorer === "ia" ? "ia" : "robo",
        onlyCaseIds: Array.isArray(merged.onlyCaseIds) ? merged.onlyCaseIds.slice(0, 2000) : undefined,
        checkAccess: !!merged.checkAccess,
        security: !!merged.security,
        genLoad: merged.genLoad !== false,
        genForms: merged.genForms !== false,
        genLogin: merged.genLogin !== false,
        ai: merged.ai !== false,
        rerunOnly: !!options.rerunOnly,
        trigger: options.trigger || "manual",
      },
    },
  });
  // roda em segundo plano; erros viram status FAILED na própria rodada
  void runAutopilot(run.id).catch(async (err) => {
    if (err instanceof CancelledError || isCancelled(run.id)) {
      // já marcada como CANCELLED; guarda o que a exploração aprendeu até aqui
      const part = partialByRun.get(run.id);
      if (part) await prisma.autopilotRun.update({ where: { id: run.id }, data: { report: part, pagesFound: part.pagesExplored || 0 } }).catch(() => {});
      partialByRun.delete(run.id);
      return;
    }
    console.error("[autopilot] falhou:", err);
    await prisma.autopilotRun
      .update({ where: { id: run.id }, data: { status: "FAILED", errorMessage: err?.message || String(err), finishedAt: new Date() } })
      .catch(() => {});
  });
  return run;
}

/**
 * Uma rodada por perfil, uma depois da outra ("todos os perfis"): a regressão é feita com o login de cada um.
 * Com um só perfil (ou nenhum) é a rodada normal.
 */
export async function startAutopilotForProfiles(projectId: string, options: AutopilotOptions, profiles: string[]) {
  const list = [...new Set(profiles.map((p) => String(p || "").trim()).filter(Boolean))].slice(0, 12);
  if (list.length <= 1) return startAutopilot(projectId, { ...options, profile: list[0] ?? options.profile });
  const first = await startAutopilot(projectId, { ...options, profile: list[0], sequence: { index: 1, total: list.length } });
  const seqStart = Date.now();
  void (async () => {
    let prevId = first.id;
    for (let i = 1; i < list.length; i++) {
      if (projectCancelledSince(projectId, seqStart)) break;
      for (let waited = 0; waited < 4 * 60 * 60 * 1000; waited += 3000) {
        const r = await prisma.autopilotRun.findUnique({ where: { id: prevId } }).catch(() => null);
        if (!r || r.status !== "RUNNING") break;
        await new Promise((res) => setTimeout(res, 3000));
      }
      if (projectCancelledSince(projectId, seqStart)) break;
      try {
        const next = await startAutopilot(projectId, { ...options, profile: list[i], sequence: { index: i + 1, total: list.length } });
        prevId = next.id;
      } catch (e) {
        console.error("[autopilot] sequência de perfis interrompida:", e);
        break;
      }
    }
  })();
  return first;
}

/** "Os dois": roda primeiro com o robô (regras) e, quando terminar, de novo com a IA, para comparar a eficácia. */
export async function startAutopilotBoth(projectId: string, options: AutopilotOptions, profiles: string[]) {
  const bothStart = Date.now();
  const first = await startAutopilotForProfiles(projectId, { ...options, explorer: "robo" }, profiles);
  void (async () => {
    // espera TODAS as rodadas do robô (inclui a sequência de perfis) terminarem
    for (let waited = 0; waited < 6 * 60 * 60 * 1000; waited += 4000) {
      const running = await prisma.autopilotRun.count({ where: { projectId, status: "RUNNING" } }).catch(() => 0);
      if (!running) break;
      await new Promise((res) => setTimeout(res, 4000));
    }
    if (projectCancelledSince(projectId, bothStart)) return;
    try {
      await startAutopilotForProfiles(projectId, { ...options, explorer: "ia" }, profiles);
    } catch (e) {
      console.error("[autopilot] rodada da IA (comparação) não iniciou:", e);
    }
  })();
  return first;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
}


/** Cancelamento: a rodada para na próxima checagem (a cada etapa e a cada tela explorada). */
export class CancelledError extends Error {
  constructor() { super("Rodada cancelada."); this.name = "CancelledError"; }
}
const cancelledRuns = new Set<string>();
const cancelledProjectAt = new Map<string, number>();
const runExecutionIds = new Map<string, string[]>();
/** o que a exploração já aprendeu: se a rodada for cancelada, isso vira um relatório parcial (o aprendizado não se perde) */
const partialByRun = new Map<string, any>();
const isCancelled = (runId: string) => cancelledRuns.has(runId);
/** true se o projeto foi cancelado depois de `since` (interrompe sequências de perfis e o "os dois"). */
const projectCancelledSince = (projectId: string, since: number) => (cancelledProjectAt.get(projectId) || 0) >= since;

/** Cancela as rodadas em andamento do projeto (ou só uma), tira da fila os testes que ainda não começaram. */
export async function cancelAutopilot(projectId: string, runId?: string): Promise<number> {
  cancelledProjectAt.set(projectId, Date.now());
  const running = await prisma.autopilotRun.findMany({ where: { projectId, status: "RUNNING", ...(runId ? { id: runId } : {}) }, select: { id: true } });
  for (const r of running) {
    cancelledRuns.add(r.id);
    const ids = new Set(runExecutionIds.get(r.id) || []);
    if (ids.size) {
      try {
        const jobs = await executionQueue.getJobs(["waiting", "delayed", "paused"]);
        for (const j of jobs) if (ids.has((j.data as any)?.executionId)) await j.remove().catch(() => {});
      } catch { /* sem fila disponível: os testes em andamento terminam sozinhos */ }
      await prisma.execution.updateMany({ where: { id: { in: [...ids] }, status: "PENDING" }, data: { status: "SKIPPED" as any, notes: "Rodada cancelada antes de este teste começar." } }).catch(() => {});
    }
    await prisma.autopilotRun.update({ where: { id: r.id }, data: { status: "CANCELLED", phase: "Cancelada", errorMessage: "Cancelada por você.", finishedAt: new Date() } }).catch(() => {});
  }
  return running.length;
}

async function setPhase(runId: string, phase: string, extra: Record<string, unknown> = {}) {
  if (isCancelled(runId)) throw new CancelledError();
  await prisma.autopilotRun.update({ where: { id: runId }, data: { phase, ...extra } });
}

/** Observações de campos vistos nos formulários → sugestões na Massa de dados. */
export function observationsFromForms(forms: FormSpec[]): LearnedObservation[] {
  const out: LearnedObservation[] = [];
  for (const form of forms) {
    for (const f of form.fields) {
      if (f.type === "password" || f.type === "checkbox" || f.type === "radio" || f.tag === "select") continue;
      const key = fieldKey(f);
      if (!key) continue;
      out.push({
        key,
        type: inferFieldType([f.name, f.id, f.label, f.placeholder].join(" "), f.type),
        inputType: f.type,
        constraints: { required: f.required || undefined, minLength: f.minLength, maxLength: f.maxLength, pattern: f.pattern },
      });
    }
  }
  return out;
}

export async function runAutopilot(runId: string): Promise<void> {
  const run = await prisma.autopilotRun.findUnique({ where: { id: runId } });
  if (!run) throw new Error("Rodada não encontrada");
  const project = await prisma.project.findUnique({ where: { id: run.projectId } });
  if (!project) throw new Error("Projeto não encontrado");
  const opts = (run.options || {}) as AutopilotOptions;
  const apiSpec = await prisma.apiSpec.findUnique({ where: { projectId: project.id } });
  const apiOnly = !!opts.apiOnly && !!apiSpec;
  // só-API não precisa da URL da interface; usa a da API
  const rawBase = project.baseUrl || (apiOnly ? apiSpec!.baseUrl : "");
  if (!rawBase) throw new Error("Projeto sem URL base");
  const baseUrl = stripTrailingSlash(rawBase) as string;
  const warnings: string[] = [];
  if (opts.profile) warnings.push(`Rodada feita COMO o perfil “${opts.profile}”${opts.sequence ? ` (${opts.sequence.index} de ${opts.sequence.total} perfis)` : ""}: as telas, os menus e os testes refletem o que esse perfil enxerga. O resultado anterior usado para comparar (regressão) é o da última rodada deste mesmo perfil.`);
  setAutoTag(opts.autoTag);
  const tag = getAutoTag();
  // o que o robô já tinha aprendido na rodada anterior (para dizer o que é novidade)
  // rodadas de perfis diferentes não se comparam (cada perfil enxerga telas e permissões diferentes)
  const prevCandidates = await prisma.autopilotRun.findMany({ where: { projectId: project.id, status: "COMPLETED", NOT: { id: runId } }, orderBy: { createdAt: "desc" }, take: 25 }).catch(() => [] as any[]);
  const prevRun = (prevCandidates as any[]).find((r) => String(((r.options || {}) as any).profile || "") === String(opts.profile || "")) || null;
  const prevReport = (prevRun?.report || null) as any;
  // telas que as últimas rodadas deste perfil já conheciam (união das últimas 10)
  const knownPaths = new Set<string>();
  if (!opts.revisitAll) {
    for (const r of (prevCandidates as any[]).filter((x) => String(((x.options || {}) as any).profile || "") === String(opts.profile || "")).slice(0, 10)) {
      for (const pg of ((r.report?.map?.pages || []) as { path: string }[])) if (pg?.path) knownPaths.add(pg.path);
    }
  }

  // 1) explorar (já logado, se houver perfil)
  await setPhase(runId, "Explorando o sistema…");
  const auth = opts.profile ? await authForProfile(project as any, opts.profile) : await getProjectAuth(project);
  if (opts.profile && !auth) throw new Error(`O perfil “${opts.profile}” não tem login e senha em Massa de dados. Cadastre esse perfil ou escolha outro.`);
  const rules = await loadRules(project.id);
  const memory = await loadMemory(project.id);
  // exploração por IA: só vale com IA configurada; sem ela o robô (regras) explora e o relatório avisa
  const aiExplore = opts.explorer === "ia" && hasLLM() && !opts.rerunOnly && !opts.apiOnly;
  let aiCalls = 0;
  if (opts.explorer === "ia" && !hasLLM()) warnings.push("Exploração por IA pedida, mas nenhuma IA está configurada (ANTHROPIC_API_KEY ou AI_BASE_URL): o robô (regras) explorou no lugar. O gráfico de eficácia conta esta rodada como “robô”.");
  let suppressed = 0;
  let proposedCount = 0;
  if (opts.writesBlocked) warnings.push('"Cria dados" foi desligado nesta rodada: o projeto está marcado como produção, ou é uma rodada automática em um endereço que o robô não reconhece como de teste. Para permitir, marque o projeto como "Homologação / teste" no card "Cria dados".');
  if (opts.apiOnly && !apiSpec) warnings.push("Nenhum contrato de API importado: rodei só a interface. Importe o contrato em API.");
  // CRUD só nos módulos marcados para retestar (os desmarcados não ganham itens novos)
  const crawlExcluded = new Set(await loadExcluded(project.id).catch(() => [] as string[]));
  const crawlRegistered = await loadRegistered(project.id).catch(() => [] as string[]);
  const canCreate = (u: string) => !crawlExcluded.has(moduleOf(relativePath(u, baseUrl), { base: basePathOf(baseUrl), registered: crawlRegistered }));
  // guiado pelos casos: nomes de menus/telas citados nos passos + telas que o robô já aprendeu em rodadas anteriores
  let hints = { labels: [] as string[], urls: [] as string[] };
  if (!apiOnly && !opts.rerunOnly) {
    const caseRows = await prisma.testCase
      .findMany({ where: { projectId: project.id, status: { not: "DEPRECATED" }, NOT: { tags: { has: "autopilot" } } }, select: { title: true, preconditions: true, steps: true } })
      .catch(() => [] as any[]);
    const caseTexts: string[] = [];
    for (const c of caseRows as any[]) {
      caseTexts.push(String(c.title || ""), String(c.preconditions || ""));
      for (const st of Array.isArray(c.steps) ? c.steps : []) caseTexts.push(String(st?.action || st || ""));
    }
    hints = extractNavHints(caseTexts);
    const learned = ((prevReport?.guided || []) as { url?: string; found: boolean }[]).filter((g) => g.found && g.url).map((g) => g.url as string);
    // telas que a pessoa pediu para visitar sempre (endereços e nomes de menu)
    const mine = splitVisit(await loadVisitScreens(project.id).catch(() => [] as string[]));
    hints.urls = [...new Set([...mine.urls, ...hints.urls, ...learned])];
    hints.labels = [...new Set([...mine.labels, ...hints.labels])];
  }
  const acceptedAIValues: { key: string; type: string; value: string }[] = [];
  const crawl: Awaited<ReturnType<typeof runExploratoryCrawl>> = apiOnly || opts.rerunOnly
    ? ({ pages: [], authMessage: undefined } as any)
    : await runExploratoryCrawl(baseUrl, {
        maxPages: opts.deep ? clamp(opts.maxPages, 1, 80, 40) : clamp(opts.maxPages, 1, 30, 10),
        maxDepth: opts.deep ? 3 : 2,
        collectStructure: true,
        deep: !!opts.deep,
        maxClicksPerPage: 12,
        fillAndAdvance: !!opts.fillAndAdvance,
        noWrites: !!opts.noWrites,
        shouldStop: () => isCancelled(runId),
        onLearnedValue: aiExplore ? (v) => { const key = fieldKey({ name: v.name, id: v.id, label: v.label, placeholder: v.placeholder }); if (key) acceptedAIValues.push({ key, type: inferFieldType([v.name, v.id, v.label, v.placeholder].join(" "), v.type), value: v.value }); } : undefined,
        knownPaths: knownPaths.size ? knownPaths : undefined,
        onProgress: (d, t, u) => { let path = u; try { path = new URL(u).pathname + (new URL(u).hash || ""); } catch { /* usa a url inteira */ } void setPhase(runId, `Explorando as telas (${d}/${t}) — ${path.slice(0, 60)}`, { pagesFound: d }).catch(() => {}); },
        aiPlan: aiExplore ? async (inp) => { aiCalls++; return planPage({ ...inp, rules: memory.rules.map((r) => r.text) }, 12); } : undefined,
        aiFill: aiExplore ? async (inp) => { aiCalls++; return suggestFill({ ...inp, rules: memory.rules.map((r) => r.text) }); } : undefined,
        canCreate,
        skipUrl: opts.scopeCrawl && crawlExcluded.size ? (u: string) => crawlExcluded.has(moduleOf(relativePath(u, baseUrl), { base: basePathOf(baseUrl), registered: crawlRegistered })) : undefined,
        rules,
        hintLabels: hints.labels,
        hintUrls: hints.urls,
        auth: auth ? { ...auth, loginUrl: auth.loginUrl || baseUrl } : undefined,
      });
  if (crawl.guided?.length) {
    const ok = crawl.guided.filter((g) => g.found);
    const miss = crawl.guided.filter((g) => !g.found);
    const why = [...new Set(miss.map((g) => g.reason).filter(Boolean))];
    const onlyLogin = !!crawl.seenMenu?.length && crawl.seenMenu.every((t: string) => /^(entrar|login|acessar|senha|e-?mail|esqueci.*|cadastr\w+|criar conta)$/i.test(String(t).trim()));
    if (onlyLogin) warnings.unshift("ATENÇÃO: o robô só enxergou a tela de login (\"" + crawl.seenMenu!.slice(0, 3).join("\", \"") + "\"), ou seja, parece NÃO ter entrado no sistema com o perfil escolhido. Confira em Massa de dados o e-mail e a senha desse perfil e a tela de login do projeto; sem login o robô não vê menus nem executa os casos.");
    warnings.push(`Guiado pelos casos: ${ok.length} de ${crawl.guided.length} tela(s) citadas nos seus casos foram abertas pelo nome do menu${ok.length ? ` (${ok.slice(0, 5).map((g) => g.label).join(", ")})` : ""}.${miss.length ? ` Não abri: ${miss.slice(0, 8).map((g) => g.label).join(", ")}${why.length ? ` — ${why.join("; ")}` : ""}.` : ""}${miss.length && (crawl as any).guidedNote ? ` Diagnóstico: ${(crawl as any).guidedNote}.` : ""}${miss.length && crawl.seenMenu?.length ? ` Textos que o robô enxergou na tela inicial: ${crawl.seenMenu.slice(0, 25).join(" · ")}.` : ""} As que o robô abriu ficam memorizadas para as próximas rodadas.`);
  }
  {
    // a mesma chamada falhando em várias telas costuma ser UM defeito só: avisa em vez de parecer dezenas
    const byCall = new Map<string, Set<string>>();
    for (const pg of crawl.pages as any[]) for (const e of pg.apiErrors || []) {
      let path = String(e.url || "");
      try { path = new URL(path).pathname; } catch { /* mantém */ }
      const k = `${e.method} ${path} → ${e.status}`;
      if (!byCall.has(k)) byCall.set(k, new Set());
      byCall.get(k)!.add(String(pg.url));
    }
    for (const [k, set] of byCall) if (set.size >= 3) warnings.push(`A mesma chamada falhou em ${set.size} telas: ${k}. Provavelmente é UM defeito só (do sistema, ou algo que depende de como o robô entrou). Abra uma dessas telas no seu navegador (F12 → Network) e veja se a chamada também dá erro; se der, é bug do sistema e vale um único bug.`);
  }
  {
    const found: string[] = [];
    for (const pg of crawl.pages as any[]) for (const it of pg.interactions || []) if (it.modal) {
      let pth = pg.url; try { pth = new URL(pg.url).pathname; } catch { /* mantém */ }
      found.push(`${pth}: “${it.label}” abre “${it.modal.title}”${it.modal.fields?.length ? ` (campos: ${it.modal.fields.slice(0, 6).join(", ")})` : ""}`);
    }
    if (found.length) warnings.push(`Janelas descobertas ao clicar: ${found.slice(0, 8).join(" | ")}${found.length > 8 ? ` … (+${found.length - 8})` : ""}. Use esses títulos nos resultados esperados dos casos.`);
  }
  if (opts.scopeCrawl && !apiOnly && !opts.rerunOnly) warnings.push(crawlExcluded.size ? `Rodada só dos módulos marcados: as telas de ${crawlExcluded.size} módulo(s) desmarcado(s) (${[...crawlExcluded].slice(0, 5).join(", ")}${crawlExcluded.size > 5 ? "…" : ""}) não foram exploradas nem testadas. Mude em \"Módulos para retestar\".` : 'Rodada só dos módulos marcados: todos estão marcados, então nada ficou de fora. Desmarque os que não quer testar em "Módulos para retestar".');
  if (opts.noWrites) warnings.push("Rodada de CONFERÊNCIA: nada foi gravado no PTHI. Tudo o que os testes tentaram gravar (criar, editar, excluir) foi bloqueado e simulado. Para criar de verdade, use \"Enviar ao sistema\" neste relatório: ele repete só os casos que passaram, com o mesmo perfil.");
  if (!auth && !apiOnly) warnings.push("Nenhum perfil de acesso cadastrado: só foram testadas as páginas públicas. Cadastre um perfil em Massa de dados.");
  if (crawl.authMessage && /falhou|erro|não tem tela de login|não realizado|não encontrei/i.test(crawl.authMessage)) warnings.push(crawl.authMessage);
  if (opts.fillAndAdvance) {
    const steps = crawl.pages.reduce((n, p) => n + (p.flow?.length || 0), 0);
    warnings.push(steps ? `Preencher e avançar: ${steps} etapa(s) preenchidas e avançadas. Os textos criados levam o prefixo ${tag} — procure por ele para limpar os dados de teste.` : "Preencher e avançar: não encontrei campos com botão de avançar/salvar/enviar nas páginas exploradas.");
  }
  if (opts.deep) {
    const risky = [...new Set(crawl.pages.flatMap((p) => p.skippedRisky || []))];
    if (risky.length) warnings.push(`Regressão completa: ${risky.length} botão(ões) NÃO foram clicados por parecerem destrutivos ou de envio (ex.: ${risky.slice(0, 5).join(", ")}). Para testá-los, grave o fluxo no gravador.`);
    const clicks = crawl.pages.reduce((n, p) => n + (p.interactions?.length || 0), 0);
    if (clicks === 0) warnings.push("Regressão completa: não encontrei menus, abas ou botões clicáveis seguros. Se o sistema usa só links, o resultado é igual ao modo normal.");
  }
  if (acceptedAIValues.length) {
    try {
      const n = await saveAcceptedValues(project.id, selectLearnable(acceptedAIValues));
      if (n) warnings.push(`IA: ${n} valor(es) de campo que o sistema aceitou foram guardados na Massa de dados (origem "ia"). O robô passa a usá-los nas próximas rodadas; edite ou apague lá se algum não servir.`);
    } catch { /* só um extra */ }
  }
  if (!apiOnly && !opts.rerunOnly) {
    try {
      partialByRun.set(runId, {
        partial: true,
        tests: [],
        pages: [],
        profile: opts.profile || null,
        noWrites: !!opts.noWrites,
        map: buildMap(crawl.pages, baseUrl),
        modals: crawl.pages.flatMap((p: PageFinding) => (p.interactions || []).filter((i) => i.modal).map((i) => ({ path: (() => { try { return new URL(p.url).pathname || "/"; } catch { return p.url; } })(), trigger: i.label, title: i.modal!.title, fields: i.modal!.fields }))),
        pagesExplored: crawl.pages.length,
        guided: crawl.guided || null,
        warnings: [`Rodada cancelada. A exploração já tinha aprendido ${crawl.pages.length} tela(s); o mapa abaixo foi salvo, mas nenhum teste foi gerado ou rodado nesta rodada.`],
      });
    } catch { /* só um extra */ }
  }
  await setPhase(runId, "Aprendendo os campos…", { pagesFound: crawl.pages.length });

  // 2) aprender
  const allForms = crawl.pages.flatMap((p) => p.forms || []);
  const learned = await learn(project.id, observationsFromForms(allForms)).catch(() => 0);

  // 2b) aprender com os casos de teste que já existem (só os aprovados)
  const fromCases = await learnFromTestCases(project.id).catch(() => ({ cases: 0, fields: 0 }));

  // 3) tela de login (sem sessão) — para testes de login
  let loginForms: FormSpec[] = [];
  try {
    if (opts.rerunOnly) throw new Error("reexecução: não explora de novo");
    const loginUrl = project.authLoginUrl || baseUrl;
    const loginCrawl = await runExploratoryCrawl(loginUrl, { maxPages: 1, maxDepth: 0, collectStructure: true });
    loginForms = loginCrawl.pages[0]?.forms || [];
  } catch {
    /* sem tela de login detectável — segue sem esses testes */
  }

  // 4) gerar
  await setPhase(runId, "Gerando testes…");
  const creds = await loadCredentials(project);
  const profile = opts.profile ? (auth as any)?.profile || opts.profile : (creds.find((c) => ["admin", "padrao"].includes(c.profile)) || creds[0])?.profile;
  const registeredModules = await loadRegistered(project.id).catch(() => [] as string[]);
  // não criar outro item do robô se já existe um na tela (o cadastro continua sendo testado: preenche, mas não envia)
  const ownNow = opts.submitForms && (opts as any).reuseOwn !== false ? (await loadOwn(project.id).catch(() => [])).filter((e) => !e.gone).map((e) => ({ url: e.url, text: e.text })) : [];
  const reusedOwn: string[] = [];
  const ctx: GenContext = { baseUrl, rules, autoFill: !!opts.fillAndAdvance, submitForms: !!opts.submitForms, ownItems: ownNow, reusedOwn,
    profile,
    accessibility: opts.accessibility !== false,
    performance: opts.performance !== false,
    responsive: !!opts.responsive,
    modulesRegistered: registeredModules,
    perfBudgetMs: clamp(opts.perfBudgetMs, 500, 60000, 4000),
  };
  const generated: GeneratedTest[] = [];
  const seen = new Set<string>();
  // tipos de teste que você desligou no painel "Tipos de teste"
  const kindOff = (t: GeneratedTest) =>
    (opts.genLoad === false && t.tags.some((x) => ["smoke", "conteudo", "tabela"].includes(x))) || (opts.genForms === false && t.tags.includes("formulario"));
  const add = (list: GeneratedTest[]) =>
    list.forEach((t) => {
      if (kindOff(t)) return;
      if (!seen.has(t.key)) {
        seen.add(t.key);
        generated.push(t);
      }
    });
  // contrato de API de outro sistema no projeto? (ex.: importado por engano de outro projeto)
  if (apiSpec && !opts.rerunOnly) {
    const mism = specHostMismatch(baseUrl, (apiSpec as any).baseUrl);
    if (mism) warnings.push(`O contrato de API deste projeto aponta para ${mism.api}, e o sistema testado é ${mism.app}. Se o contrato é de outro projeto, remova-o em API → Remover contrato; os testes de API dele não dizem nada sobre este sistema.`);
  }
  if (!apiOnly && !opts.rerunOnly) {
    if (opts.genLogin !== false) add(generateLoginTests(project.authLoginUrl || baseUrl, loginForms, ctx));
    crawl.pages.filter(isTestablePage).forEach((p) => add(generateForPage(p, ctx)));
  }
  if (reusedOwn.length) warnings.push(`Reaproveitei itens do robô em ${[...new Set(reusedOwn)].slice(0, 4).join(", ")}${new Set(reusedOwn).size > 4 ? "…" : ""}: o cadastro foi preenchido, mas não enviado, para não criar outro (${[...new Set(reusedOwn)].length} tela(s)).`);
  // testes de API a partir do contrato (se importado)
  let apiCount = 0;
  if (apiSpec && !opts.rerunOnly) {
    const apiCtx = contextOf(apiSpec);
    const { tests: apiTests, skippedWrites } = generateApiTests(apiSpec.spec as any, apiCtx);
    add(apiTests.map((t) => apiTestToGenerated(t, apiCtx)));
    const cycles = generateApiCycles(apiSpec.spec as any, apiCtx);
    add(cycles);
    apiCount = apiTests.length + cycles.length;
    if (skippedWrites) warnings.push(`${skippedWrites} teste(s) de API que alteram dados não foram gerados (permita em API → "Testes que escrevem dados" — só em homologação).`);
    const tokenProfile = creds.find((c) => c.profile === "api" && c.password);
    if ((apiSpec.spec as any).endpoints?.some((e: any) => e.secured) && !tokenProfile) warnings.push("A API exige autenticação, mas nenhum token foi cadastrado (API → Token). Os testes autenticados vão falhar com 401.");
  }
  // 2c) permissões: as mesmas telas com cada perfil e sem login
  let access: AccessReport | null = null;
  if (opts.checkAccess && !apiOnly && !opts.rerunOnly && crawl.pages.length) {
    try {
      await setPhase(runId, "Testando permissões por perfil…");
      const paths = [...new Set(crawl.pages.map((p) => { try { return new URL(p.url).pathname; } catch { return ""; } }).filter(Boolean))].slice(0, 40);
      const mainName = profile || "principal";
      const results: Record<string, Map<string, any>> = {};
      results[mainName] = await probeAccess(baseUrl, auth ? { ...auth, loginUrl: auth.loginUrl || baseUrl } : undefined, paths);
      for (const c of creds) {
        if (c.profile === profile || c.profile === "api" || !c.username || !c.password) continue;
        results[c.profile] = await probeAccess(baseUrl, { loginUrl: auth?.loginUrl || baseUrl, username: c.username, password: c.password }, paths).catch(() => new Map());
      }
      results["anônimo"] = await probeAccess(baseUrl, undefined, paths);
      access = compareAccess(mainName, results, paths);
      const fa_ = applyMemory(access.findings.filter((f) => ![...memory.publicPaths].some((pp) => f.message.startsWith(`${pp} abre SEM login`))), (f) => fingerprint("acc", "", f.message), memory);
      suppressed += fa_.suppressed;
      access = { ...access, findings: fa_.kept };
      proposedCount += await saveProposals(project.id, proposalsFromAccess(access.findings)).catch(() => 0);
      const high = access.findings.filter((f) => f.severity === "alto").length;
      if (high) warnings.push(`Permissões: ${high} possível(is) falha(s) de controle de acesso — veja o card "Permissões".`);
      if (creds.filter((c) => c.profile !== "api").length < 2) warnings.push("Permissões: só há um perfil cadastrado, comparei apenas com o acesso sem login. Cadastre também um perfil comum para comparar.");
    } catch (e: any) {
      warnings.push(`Permissões: não consegui testar (${e?.message || e}).`);
    }
  }
  // 2c-2) matriz de permissões declarada (o que cada perfil acessa e pode criar/editar/excluir) — só leitura
  let permissions: PermissionsReport | null = null;
  if (!apiOnly && !opts.rerunOnly) {
    try {
      const matrix = await loadMatrix(project.id);
      if (Object.keys(matrix).length) {
        await setPhase(runId, "Conferindo a matriz de permissões…");
        const known = [...new Set(crawl.pages.map((p) => { try { return new URL(p.url).pathname; } catch { return ""; } }).filter(Boolean))];
        permissions = await checkPermissions(baseUrl, auth?.loginUrl || baseUrl, matrix, creds, known);
        for (const n of permissions.notes) warnings.push(`Permissões: ${n}`);
        if (permissions.findings.length) {
          const b = await reportPermissionFindings(project.id, baseUrl, permissions.findings).catch(() => null);
          const high = permissions.findings.filter((f) => f.severity === "alto").length;
          warnings.push(`Permissões: ${permissions.findings.length} divergência(s) da matriz declarada${high ? ` (${high} grave(s))` : ""}${b ? ` — bugs: ${b.created} novo(s), ${b.reopened} reaberto(s), ${b.existing} já abertos` : ""}.`);
        } else if (permissions.rows.length) {
          warnings.push(`Permissões: ${permissions.profiles.length} perfil(is) conferido(s) em ${permissions.rows.length} tela(s) — tudo conforme a matriz declarada.`);
        }
      }
    } catch (e: any) {
      warnings.push(`Permissões: não consegui conferir a matriz (${e?.message || e}).`);
    }
  }
  // 2d) segurança básica (só GET, sem alterar dados)
  let security: SecurityFinding[] | null = null;
  if (opts.security && !apiOnly && !opts.rerunOnly && crawl.pages.length) {
    try {
      await setPhase(runId, "Verificações de segurança…");
      const secPaths = [...new Set(crawl.pages.map((p) => { try { return new URL(p.url).pathname; } catch { return ""; } }).filter(Boolean))].slice(0, 25);
      const rawSec = await runSecurityChecks(baseUrl, auth ? { ...auth, loginUrl: auth.loginUrl || baseUrl } : undefined, secPaths);
      const fs_ = applyMemory(rawSec, (f) => fingerprint("sec", f.where, f.message), memory);
      suppressed += fs_.suppressed;
      security = fs_.kept;
      const high = security.filter((f) => f.severity === "alto").length;
      if (high) warnings.push(`Segurança: ${high} achado(s) de severidade alta — veja o card "Segurança".`);
    } catch (e: any) {
      warnings.push(`Segurança: não consegui verificar (${e?.message || e}).`);
    }
  }
  // 2e) inteligência: textos quebrados (sem IA) + revisão por IA + casos sugeridos
  const intelligence = {
    aiEnabled: false,
    smells: [] as { path: string; smells: ReturnType<typeof findSmells> }[],
    aiReview: [] as ScreenReview[],
    tables: [] as { path: string; issues: { fp?: string; kind: string; message: string }[] }[],
    proposed: 0,
    rewritten: 0,
  };
  const pathOfUrl = (u: string) => { try { return new URL(u).pathname || "/"; } catch { return u; } };
  if (!opts.rerunOnly && !apiOnly) {
    for (const p of crawl.pages) {
      const path_ = pathOfUrl(p.url);
      const f = applyMemory([...findSmells(p.text || ""), ...checkRules(p.text || "", memory.rules.map((r) => r.text))], (x) => fingerprint("smell", path_, x.kind === "regra" ? x.message : x.kind), memory);
      suppressed += f.suppressed;
      if (f.kept.length) intelligence.smells.push({ path: path_, smells: f.kept });
    }
    for (const p of crawl.pages) {
      if (!p.tableIssues?.length) continue;
      const path_ = pathOfUrl(p.url);
      const f = applyMemory(p.tableIssues, (x) => fingerprint("tabela", path_, x.message), memory);
      suppressed += f.suppressed;
      if (f.kept.length) intelligence.tables.push({ path: path_, issues: f.kept });
    }
    if (intelligence.tables.length) warnings.push(`Tabelas: problemas de ordenação, busca ou paginação em ${intelligence.tables.length} tela(s) — veja o card "Inteligência".`);
    // aprender observando: números com rótulo (desconto, taxa…) viram sugestão de regra
    try {
      const prevObs = await loadObservations(project.id);
      const merged = mergeObservations(prevObs, crawl.pages.flatMap((p) => extractMeasures(p.text || "")));
      await saveObservations(project.id, merged);
      proposedCount += await saveProposals(project.id, proposalsFromObservations(merged, memory.rules.map((r) => r.text)));
    } catch { /* aprender é um extra: nunca derruba a rodada */ }
    if (intelligence.smells.length) warnings.push(`Conteúdo: ${intelligence.smells.length} tela(s) com valores quebrados no texto (undefined, NaN, data inválida, total zerado…) — veja o card "Inteligência".`);
    intelligence.aiEnabled = hasLLM() && opts.ai !== false;
    if (intelligence.aiEnabled) {
      await setPhase(runId, "IA revisando o conteúdo das telas…");
      intelligence.aiReview = await reviewScreens(crawl.pages.map((p) => ({ path: pathOfUrl(p.url), title: p.title, text: p.text || "" })), 12, memory.rules.map((r) => r.text), (d, t) => { void setPhase(runId, `IA revisando o conteúdo das telas (${d}/${t})…`).catch(() => {}); }).catch(() => []);
      intelligence.aiReview = intelligence.aiReview.map((r) => { const f = applyMemory(r.issues, (i) => fingerprint("ai", r.path, i.message), memory); suppressed += f.suppressed; return { ...r, issues: f.kept }; }).filter((r) => r.issues.length);
      const n = intelligence.aiReview.reduce((a, r) => a + r.issues.length, 0);
      if (n) warnings.push(`IA: ${n} incoerência(s) apontadas no conteúdo das telas — confirme antes de abrir bug.`);
    } else if (opts.ai !== false && !hasLLM()) {
      warnings.push("IA desligada: o robô está usando só regras. Com uma chave (ANTHROPIC_API_KEY) ou um modelo local gratuito (AI_BASE_URL, ex.: Ollama) ele também revisa o conteúdo das telas, sugere casos novos e entende passos escritos de outro jeito.");
    }
  }
  // 4c) casos manuais (só texto): traduz os passos em português para ações e verificações reais
  let aiRewrites = 0;
  const compiled = { weak: 0, unknownSteps: [] as string[], translated: 0, unchanged: 0, e2ePending: 0, needsReview: [] as { id: string; title: string; notes: CompileNote[] }[] };
  if (!opts.rerunOnly && !apiOnly) {
    const kb = buildKnowledge(crawl.pages, baseUrl);
    if (intelligence.aiEnabled) {
      const all = await prisma.testCase.findMany({ where: { projectId: project.id, status: { not: "DEPRECATED" }, NOT: { tags: { has: "autopilot" } } }, select: { title: true, tags: true } });
      const suggestedSoFar = (all as any[]).filter((t) => (t.tags || []).includes("ia-sugerido")).length;
      if (suggestedSoFar < 30) {
        const proposals = await proposeCases(kb, (all as any[]).map((t) => t.title), 8, memory.rules.map((r) => r.text)).catch(() => []);
        const have = new Set((all as any[]).map((t) => String(t.title).toLowerCase()));
        for (const c of proposals) {
          if (have.has(c.title.toLowerCase())) continue;
          await prisma.testCase.create({ data: { projectId: project.id, title: c.title, module: moduleForAiCase(c, registeredModules), type: "FUNCTIONAL", priority: "MEDIUM", status: "READY", steps: c.steps, isAutomated: false, tags: ["ia-sugerido"] } });
          intelligence.proposed++;
        }
        if (intelligence.proposed) warnings.push(`IA: ${intelligence.proposed} caso(s) novo(s) sugeridos a partir das telas (tag ia-sugerido). Revise os títulos e passos.`);
      }
    }
    // casos legíveis a partir do que o robô fez em "Preencher e avançar"
    if (opts.fillAndAdvance) {
      const flowCases = casesFromFlows(crawl.pages, baseUrl);
      if (flowCases.length) {
        const existingFlow = await prisma.testCase.findMany({ where: { projectId: project.id, tags: { has: "robo-fluxo" } } });
        for (const c of flowCases) {
          const old = (existingFlow as any[]).find((e) => e.title === c.title);
          if (old) {
            if (stepsHash(old.steps) !== stepsHash(c.steps) && !(old.tags || []).includes("editado")) await prisma.testCase.update({ where: { id: old.id }, data: { steps: c.steps } });
          } else {
            await prisma.testCase.create({ data: { projectId: project.id, title: c.title, module: "Fluxos do robô", type: "FUNCTIONAL", priority: "MEDIUM", status: "READY", steps: c.steps, isAutomated: false, tags: ["robo-fluxo"] } });
          }
        }
        warnings.push(`Fluxos: ${flowCases.length} caminho(s) de negócio gravado(s) como casos legíveis (tag robo-fluxo). Você pode editar os passos; marque a tag "editado" para o robô não sobrescrever.`);
      }
    }
    const texts = await prisma.testCase.findMany({
      where: { projectId: project.id, status: { not: "DEPRECATED" }, NOT: { tags: { has: "autopilot" } } },
    });
    for (const tc of texts as any[]) {
      const tags: string[] = tc.tags || [];
      const steps = Array.isArray(tc.steps) ? tc.steps : [];
      if (!steps.length) continue;
      const mine = tags.includes("robo-compilado");
      // script escrito por você/gravador (sem a marca do robô) nunca é sobrescrito
      if (tc.automationScript && !mine) continue;
      const hash = stepsHash(steps);
      if (mine && tags.includes(`steps-hash:${hash}`) && tc.automationScript) { compiled.unchanged++; continue; }
      let r = compileCase(tc, kb, ctx.rules, baseUrl);
      let rewrittenByAI = false;
      if (!r.ok && intelligence.aiEnabled && aiRewrites < MAX_AI_REWRITES && r.notes.some((n) => /não reconheci|não achei a tela/.test(n.reason))) {
        aiRewrites++;
        const alt = await rewriteSteps(steps, kb).catch(() => null);
        if (alt) {
          const r2 = compileCase({ ...tc, steps: alt }, kb, ctx.rules, baseUrl);
          if (r2.ok) { r = r2; rewrittenByAI = true; intelligence.rewritten++; }
        }
      }
      if (!r.ok && /^\[E2E\]/.test(String(tc.title))) {
        // o caso encadeado só roda quando os cenários individuais forem traduzidos: não polui a lista de revisão
        compiled.e2ePending++;
        continue;
      }
      if (!r.ok) {
        compiled.needsReview.push({ id: tc.id, title: tc.title, notes: r.notes });
        for (const n of r.notes) if (/não reconheci este passo/.test(n.reason) && compiled.unknownSteps.length < 400) compiled.unknownSteps.push(String(n.text).replace(/\s+/g, " ").slice(0, 70));
        continue;
      }
      const newTags = [...tags.filter((t) => t !== "robo-compilado" && t !== "ia-reescrito" && !t.startsWith("steps-hash:")), "robo-compilado", ...(rewrittenByAI ? ["ia-reescrito"] : []), ...((r as any).weak ? ["verificacao-fraca"] : []), `steps-hash:${hash}`];
      if ((r as any).weak) compiled.weak++;
      await prisma.testCase.update({ where: { id: tc.id }, data: { automationScript: r.script, isAutomated: true, tags: newTags } });
      compiled.translated++;
    }
    if (compiled.translated) warnings.push(`Casos manuais: ${compiled.translated} caso(s) escritos em texto foram traduzidos em teste automático e entram em toda rodada.`);
    if (aiRewrites >= MAX_AI_REWRITES) warnings.push(`IA: usei o limite de ${MAX_AI_REWRITES} reescritas de passos nesta rodada (para não gastar o limite diário). Os casos restantes seguem na próxima rodada.`);
    if (compiled.weak) warnings.push(`Casos manuais: ${compiled.weak} caso(s) rodaram os passos, mas o resultado esperado está em texto livre (sem uma mensagem entre aspas ou uma tela). Para esses o robô só confere que NÃO houve erro de tela nem de API — passar não prova o resultado esperado. Para conferir de verdade, escreva o resultado esperado com a mensagem entre aspas (ex.: Mensagem "Salvo com sucesso" aparece) ou "abre a tela de X".`);
    if (compiled.unknownSteps.length) { const cnt = new Map<string, number>(); for (const t of compiled.unknownSteps) cnt.set(t, (cnt.get(t) || 0) + 1); warnings.push(`Passos que o robô não reconheceu (mais frequentes): ${[...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `“${t}”${n > 1 ? ` ×${n}` : ""}`).join(" | ")}.`); }
    if (compiled.needsReview.length) {
      const why = new Map<string, number>();
      for (const c of compiled.needsReview) for (const n of c.notes.slice(0, 1)) { const k = String(n.reason || "").replace(/\s+/g, " ").slice(0, 110); why.set(k, (why.get(k) || 0) + 1); }
      const top = [...why.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${n}× ${k}`).join(" | ");
      warnings.push(`Casos manuais: ${compiled.needsReview.length} caso(s) NÃO foram executados porque não consegui traduzir todos os passos ou falta o resultado esperado. Motivos mais comuns: ${top}. Veja o card "Casos que precisam de revisão".`);
    }
  }
  const includeRecorded = opts.includeRecorded !== false;
  let variations: GeneratedTest[] = [];
  if (includeRecorded && !opts.rerunOnly) {
    variations = await generateVariations(project.id, ctx.rules).catch(() => []);
    add(variations);
  }

  // 5) salvar (mesma chave = mesmo teste, atualizado) e marcar obsoletos
  // nomes de módulo que você trocou ou excluiu valem também para o que o robô gera de novo
  const moduleAliases = await loadAliases(project.id).catch(() => ({} as Record<string, string>));
  if (Object.keys(moduleAliases).length) for (const t of generated) if (moduleAliases[t.module]) t.module = moduleAliases[t.module];
  const existing = await prisma.testCase.findMany({ where: { projectId: project.id, tags: { has: "autopilot" } } });
  const byKey = new Map<string, any>();
  existing.forEach((tc: any) => {
    const k = (tc.tags as string[]).find((t) => t.startsWith(KEY_TAG));
    if (k) byKey.set(k.slice(KEY_TAG.length), tc);
  });
  const saved: { tc: any; test: GeneratedTest; isNew: boolean; previous: string | null }[] = [];
  for (const t of generated) {
    const data = {
      title: t.title,
      module: t.module,
      type: t.type,
      priority: t.priority,
      status: "READY",
      steps: t.steps,
      automationScript: t.script,
      isAutomated: true,
      tags: [...t.tags, `${KEY_TAG}${t.key}`],
    };
    const old = byKey.get(t.key);
    const tc = old
      ? await prisma.testCase.update({ where: { id: old.id }, data })
      : await prisma.testCase.create({ data: { projectId: project.id, ...data } });
    const last = old
      ? await prisma.execution.findFirst({ where: { testCaseId: tc.id }, orderBy: { executedAt: "desc" } })
      : null;
    saved.push({ tc, test: t, isNew: !old, previous: last?.status ?? null });
  }
  // só reexecutar: roda tudo o que já está salvo no projeto (sem explorar nem gerar de novo)
  if (opts.rerunOnly) {
    for (const [key, tc] of byKey) {
      if (tc.status === "DEPRECATED") continue;
      const last = await prisma.execution.findFirst({ where: { testCaseId: tc.id }, orderBy: { executedAt: "desc" } });
      saved.push({ tc, test: { key, title: tc.title, module: tc.module || "Geral", type: tc.type, priority: tc.priority, steps: [], script: "", tags: [] }, isNew: false, previous: last?.status ?? null });
    }
  }
  // reexecuta também os testes que você gravou/criou (fluxos ponta a ponta, casos da IA…)
  let recordedCount = 0;
  if (includeRecorded) {
    const manual = await prisma.testCase.findMany({
      where: { projectId: project.id, isAutomated: true, status: { not: "DEPRECATED" }, automationScript: { not: null }, NOT: { tags: { has: "autopilot" } } },
    });
    for (const tc of manual) {
      const last = await prisma.execution.findFirst({ where: { testCaseId: tc.id }, orderBy: { executedAt: "desc" } });
      saved.push({
        tc,
        test: { key: `manual:${tc.id}`, title: tc.title, module: tc.module || "Geral", type: "FUNCTIONAL", priority: "MEDIUM", steps: [], script: "", tags: [] },
        isNew: false,
        previous: last?.status ?? null,
      });
      recordedCount++;
    }
  }
  // casos sem módulo (ex.: importados): descobre pelo texto usando os módulos cadastrados no projeto
  if (registeredModules.length) {
    for (const it of saved) {
      const cur = String(it.tc.module || "");
      if (cur && cur !== "Geral") continue;
      const found = inferModule(`${it.tc.title} ${JSON.stringify(it.tc.steps || "")}`, registeredModules);
      if (found) {
        await prisma.testCase.update({ where: { id: it.tc.id }, data: { module: found } }).catch(() => {});
        it.tc.module = found;
        it.test.module = found;
      }
    }
  }
  // escopo do reteste: módulos que você desmarcou não são executados (os casos continuam salvos)
  const savedExcluded = await loadExcluded(project.id).catch(() => [] as string[]);
  // o que aprendi do sistema e o que mudou desde a última rodada (também usado para saber o impacto antes de executar)
  const map = opts.rerunOnly ? prevReport?.map || null : buildMap(crawl.pages, baseUrl);
  const novelties = opts.rerunOnly || !map ? null : diffMaps(prevReport?.map, map);
  const modOf = (p: string) => moduleOf(p, { base: basePathOf(baseUrl), registered: registeredModules });
  let graph: ReturnType<typeof buildGraph> | null = null;
  let autoIncluded: { module: string; because: string }[] = [];
  let excludedModules = savedExcluded;
  if (!opts.rerunOnly && map) {
    try {
      const navEdges = crawl.pages.flatMap((p) =>
        (p.interactions || []).filter((i) => i.kind === "nav" && !i.inMenu && i.urlAfter).map((i) => ({ from: modOf(relativePath(p.url, baseUrl).split("?")[0] || "/"), to: modOf(relativePath(i.urlAfter!, baseUrl).split("?")[0] || "/") }))
      );
      graph = buildGraph(map.pages, modOf, navEdges, await loadLinks(project.id).catch(() => []));
      if (savedExcluded.length) {
        const pre = analyzeImpact(changedModules(novelties, [], modOf), graph, savedExcluded);
        const eff = effectiveExcluded(savedExcluded, pre, await loadAutoImpact(project.id).catch(() => true));
        excludedModules = eff.excluded;
        autoIncluded = eff.autoIncluded;
        if (autoIncluded.length) warnings.push(`Reteste ampliado: ${autoIncluded.map((a) => `“${a.module}” (pode ter sido afetado por “${a.because}”)`).join(", ")} estavam fora do reteste e entraram nesta rodada. Sua seleção salva não mudou.`);
      }
    } catch { /* análise de impacto é um extra: nunca derruba a rodada */ }
  }
  const scoped = applyScope(saved, excludedModules);
  const skippedByScope = scoped.skipped;
  saved.length = 0;
  saved.push(...scoped.run);
  if (skippedByScope.length) {
    const names = [...new Set(skippedByScope.map((s) => String(s.tc.module || "Geral")))];
    warnings.push(`Escopo do reteste: ${skippedByScope.length} teste(s) de ${names.length} módulo(s) ficaram de fora (${names.slice(0, 5).join(", ")}${names.length > 5 ? "…" : ""}). Mude em "Módulos para retestar".`);
  }
  if (opts.onlyCaseIds?.length) {
    const ids = new Set(opts.onlyCaseIds.map(String));
    const keep = saved.filter((it) => ids.has(String(it.tc.id)));
    saved.length = 0;
    saved.push(...keep);
  }
  // "só os casos deste perfil": mantém os casos cuja pré-condição pede o perfil escolhido
  if (opts.profile && opts.profileCasesOnly) {
    const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const want = norm(opts.profile).replace(/^administrador$/, "admin");
    const keep = saved.filter((it) => {
      const p = profileFromText(it.tc.preconditions);
      if (!p) return false;
      const w = norm(p).replace(/^administrador$/, "admin");
      return w === want || w.startsWith(want) || want.startsWith(w);
    });
    const dropped = saved.length - keep.length;
    saved.length = 0;
    saved.push(...keep);
    warnings.push(keep.length ? `Só os casos do perfil ${opts.profile}: ${keep.length} caso(s) executado(s); ${dropped} de outros perfis (ou sem perfil na pré-condição) ficaram de fora.` : `Nenhum caso tem o perfil ${opts.profile} na pré-condição ("Usuário logado como ${opts.profile}"), então nada foi executado.`);
  }
  // por perfil: "antes" é o resultado da última rodada DESTE perfil (o resultado de outro perfil não vale como histórico)
  if (opts.profile) {
    const prevStatus = new Map<string, string>(((prevReport?.tests || []) as any[]).map((t) => [String(t.testCaseId), String(t.status)]));
    for (const it of saved) it.previous = prevStatus.get(String(it.tc.id)) ?? null;
  }
  // o que falhou antes roda primeiro: o resultado mais importante aparece cedo
  saved.sort((a, b) => Number(b.previous === "FAILED") - Number(a.previous === "FAILED"));
  // regressão por IA: a IA decide a ordem (o que mudou e o que falhou antes primeiro); nada é pulado
  if (opts.explorer === "ia" && hasLLM() && saved.length >= 3) {
    const changes = hasNovelties(novelties) ? [...novelties!.newPages.map((x) => `tela nova ${x}`), ...novelties!.removedPages.map((x) => `tela removida ${x}`), ...novelties!.newMenu.map((x) => `menu novo ${x}`)] : [];
    aiCalls++;
    const order = await prioritizeCases(saved.map((x) => ({ title: x.tc.title, module: String(x.tc.module || "Geral"), lastFailed: x.previous === "FAILED" })), changes).catch(() => null);
    if (order) {
      const first = new Set(order);
      const head = order.map((i) => saved[i]);
      const rest = saved.filter((_, i) => !first.has(i));
      saved.length = 0;
      saved.push(...head, ...rest);
      warnings.push("Regressão por IA: a IA definiu a ordem de execução (o que mudou e o que falhou antes rodam primeiro). Nenhum caso foi pulado.");
    }
  }
  // dependências: o que cria (startup, edital…) roda antes do que usa; cada "onda" espera a anterior terminar
  const order = orderLevels(saved.map((s) => ({ title: s.tc.title, preconditions: (s.tc as any).preconditions, steps: (s.tc as any).steps })));
  const maxLevel = Math.max(0, ...order.levels);
  if (maxLevel > 0) warnings.push(`Ordem de execução: ${order.deps.length} dependência(s) entre casos (ex.: ${[...new Set(order.deps.map((d) => `“${d.caso}” precisa de ${d.precisa}`))].slice(0, 4).join("; ")}). O que cria roda antes do que usa, em ${maxLevel + 1} etapa(s).`);

  const obsolete: string[] = [];
  for (const [key, tc] of byKey) {
    if (!opts.rerunOnly && !seen.has(key) && tc.status !== "DEPRECATED") {
      await prisma.testCase.update({ where: { id: tc.id }, data: { status: "DEPRECATED" } });
      obsolete.push(tc.title);
    }
  }
  await setPhase(runId, `Executando ${saved.length} testes…`, { totalTests: saved.length });

  // 6) executar na fila e aguardar
  const executionIds: string[] = [];
  runExecutionIds.set(runId, executionIds);
  for (const s of saved) {
    const ex = await prisma.execution.create({ data: { testCaseId: s.tc.id, status: "PENDING" } });
    executionIds.push(ex.id);
  }
  const deadline = Date.now() + executionWaitMs(saved.length);
  for (let lv = 0; lv <= maxLevel && Date.now() < deadline; lv++) {
    const wave = executionIds.filter((_, i) => order.levels[i] === lv);
    if (!wave.length) continue;
    for (const id of wave) await executionQueue.add("run", { executionId: id, live: false, profile: opts.profile || undefined, noWrites: !!opts.noWrites });
    while (Date.now() < deadline) {
      const rows = await prisma.execution.findMany({ where: { id: { in: executionIds } }, select: { id: true, status: true } });
      const done = rows.filter((r: any) => r.status !== "PENDING").length;
      await setPhase(runId, `Executando testes (${done}/${saved.length})${maxLevel ? ` — etapa ${lv + 1} de ${maxLevel + 1}` : ""}…`);
      const waveSet = new Set(wave);
      if (rows.filter((r: any) => waveSet.has(r.id) && r.status === "PENDING").length === 0) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  // 7) relatório
  await setPhase(runId, "Montando o relatório…");
  const results = await prisma.execution.findMany({ where: { id: { in: executionIds } } });
  const resultById = new Map<string, any>(results.map((r: any) => [r.id, r]));
  const tests = saved.map((s, i) => {
    const ex = resultById.get(executionIds[i]);
    const status: string = ex?.status || "PENDING";
    const ok = status === "PASSED";
    let change: "novo" | "regressao" | "corrigido" | "igual" = "igual";
    if (s.isNew || !s.previous) change = "novo";
    else if (s.previous === "PASSED" && !ok) change = "regressao";
    else if (s.previous !== "PASSED" && ok) change = "corrigido";
    return {
      testCaseId: s.tc.id,
      key: s.test.key,
      title: s.test.title,
      module: s.test.module,
      type: s.test.type,
      status,
      change,
      executionId: executionIds[i],
      error: ok ? undefined : (ex?.notes || (status === "PENDING" ? "Não terminou no tempo limite." : undefined)),
      category: ok ? undefined : classifyFailure(ex?.notes || (status === "PENDING" ? "Tempo limite do navegador" : ""), []).category,
      evidenceUrl: ex?.evidenceUrl || undefined,
      videoUrl: ex?.videoUrl || undefined,
      // onde aconteceu o erro (passo, tela e o que ocorreu) — só para o que falhou
      where: ok || status === "PENDING" ? undefined : (() => { try { return describeWhere({ title: s.test.title, steps: (s.tc.steps as any[]) || [], error: ex?.notes || "", startPath: s.tc.startPath }); } catch { return undefined; } })(),
    };
  });
  // liga cada falha ao bug aberto do mesmo caso (o relatório mostra o bug e leva até ele)
  try {
    const failedIds = (tests as any[]).filter((t) => t.status === "FAILED").map((t) => t.testCaseId);
    if (failedIds.length) {
      const openBugs = await prisma.bug.findMany({ where: { testCaseId: { in: failedIds }, status: { in: ["OPEN", "IN_PROGRESS", "IN_REVIEW", "REOPENED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, status: true, testCaseId: true } });
      const byCase = new Map<string, any>();
      for (const b of openBugs as any[]) if (!byCase.has(b.testCaseId)) byCase.set(b.testCaseId, b);
      for (const t of tests as any[]) { const b = byCase.get(t.testCaseId); if (b) { t.bugId = b.id; t.bugTitle = b.title; t.bugStatus = b.status; } }
    }
  } catch { /* só um extra */ }
  // impacto e "depois de qual mudança" dentro do bug (leitura do robô; o QA completa o resto)
  await enrichBugImpact(project.id, tests as any[], opts.profile || null).catch(() => 0);
  const envFails = tests.filter((t: any) => t.category === "ambiente").length;
  if (envFails) warnings.push(`${envFails} falha(s) parecem problema de ambiente ou de acesso (servidor/rede fora do ar, ou login que não funcionou), não bug do sistema — nenhum bug foi aberto para elas. Confira o ambiente e o perfil de acesso e rode de novo.`);
  const testFails = tests.filter((t: any) => t.category === "teste").length;
  if (testFails) warnings.push(`${testFails} falha(s) parecem teste desatualizado (elemento não encontrado — a tela pode ter mudado). Rode o Autopilot completo para reaprender a tela.`);
  // dados que o robô criou no sistema (tag): lista sempre que criou algo; edita/apaga só se você pediu
  let crudRows: { url: string; read: number; update: string; remove: string }[] = [];
  let ownData: { tag: string; found: { url: string; text: string }[]; edited: number; deleted: number; skipped: number } | null = null;
  if (!apiOnly && (opts.fillAndAdvance || opts.submitForms || opts.editOwn || opts.deleteOwn)) {
    try {
      const urls = (opts.rerunOnly ? (prevReport?.pages || []).map((p: any) => p.url) : crawl.pages.map((p: PageFinding) => p.url)).filter(Boolean);
      if (urls.length) {
        if (opts.deleteOwn || opts.editOwn) urls.splice(0, urls.length, ...orderForCrud(urls));
        await setPhase(runId, opts.deleteOwn ? "Limpando o que o robô criou…" : "Conferindo o que o robô criou…");
        const r = await cleanupOwnData(auth ? { ...auth, loginUrl: auth.loginUrl || baseUrl } : undefined, urls, { tag, edit: !!opts.editOwn, remove: !!opts.deleteOwn });
        ownData = { tag, found: r.found.slice(0, 100).map((i) => ({ url: i.url, text: i.text })), edited: r.edited, deleted: r.deleted, skipped: r.skipped.length };
        crudRows = r.crud || [];
        await recordOwn(project.id, r.found.map((i) => ({ url: i.url, text: i.text })), urls as string[], runId).catch(() => {});
        const left = r.found.length - r.deleted;
        // o sistema falhou ao excluir (erro HTTP/JS ou item que não some depois de confirmado): abre bug
        if ((opts.deleteOwn || opts.editOwn) && r.deleteFailures?.length) {
          const b = await reportDeleteFailures(project.id, baseUrl, r.deleteFailures, tag, registeredModules, auth ? { profile: (auth as any).profile, username: (auth as any).username, password: (auth as any).password } : null).catch(() => null);
          if (b) warnings.push(`Exclusão com problema no sistema: ${r.deleteFailures.length} falha(s) ao editar/excluir o que o robô criou — ${b.created} bug(s) aberto(s), ${b.reopened} reaberto(s), ${b.existing} já existia(m). Falhas só do robô (botão/confirmação não encontrados) não viram bug.`);
        }
        warnings.push(
          r.found.length
            ? `Criado pelo robô (tag ${tag}): ${r.found.length} item(ns) encontrado(s)${opts.editOwn ? `, ${r.edited} editado(s)` : ""}${opts.deleteOwn ? `, ${r.deleted} apagado(s)` : ""}${left > 0 && opts.deleteOwn ? `; ${left} ficou(aram) (sem botão de excluir único ou não confirmou) — procure por ${tag}` : !opts.deleteOwn ? ` — procure por ${tag} para ver ou limpar` : ""}.`
            : `Criado pelo robô (tag ${tag}): nenhum item com a tag apareceu nas telas visitadas.`
        );
      }
    } catch (err: any) {
      warnings.push(`Não consegui conferir o que o robô criou: ${String(err?.message || err).slice(0, 120)}`);
    }
  }

  const passed = tests.filter((t) => t.status === "PASSED").length;
  // "falharam" = só os que falharam de verdade; os que não terminaram no tempo limite são contados à parte (não são bug nem falha do teste)
  const notFinished = tests.filter((t) => t.status === "PENDING").length;
  const failed = tests.length - passed - notFinished;
  if (notFinished) warnings.push(`${notFinished} teste(s) NÃO TERMINARAM no tempo limite e não foram contados como falha. Rode de novo com "Retestar o que já está salvo" ou aumente EXECUTION_CONCURRENCY no .env (ex.: 3) para a rodada caber no tempo.`);
  const pages = opts.rerunOnly ? prevReport?.pages || [] : crawl.pages.map((p: PageFinding) => ({
    url: p.url,
    title: p.title,
    forms: p.formsFound,
    consoleErrors: p.consoleErrors.length,
    httpErrors: p.httpErrors.length,
    apiErrors: [...p.apiErrors, ...(p.interactions || []).flatMap((i) => i.apiErrors.map((e) => ({ ...e, trigger: i.label }))), ...(p.flow || []).flatMap((f) => f.apiErrors.map((e) => ({ ...e, trigger: f.advance.label })))].slice(0, 20),
    clicks: (p.interactions?.length || 0) + (p.flow?.length || 0),
    screenshotUrl: p.screenshotUrl,
  }));

  // o que o robô aprendeu do sistema e o que mudou desde a última rodada
  if (hasNovelties(novelties)) {
    const n = novelties!;
    warnings.push(`Novidades desde a última rodada: ${n.newPages.length} tela(s) nova(s), ${n.newMenu.length} item(ns) de menu novo(s), ${n.newFields.length} campo(s) novo(s)${n.removedPages.length ? `, ${n.removedPages.length} tela(s) que sumiram` : ""}. Os testes novos já foram gerados e executados.`);
  }
  // impacto entre módulos: o que mudou (inclusive testes que passaram a falhar) pode ter afetado quem se liga a ele
  let impact: ImpactItem[] = [];
  if (!opts.rerunOnly && map && graph) {
    try {
      const regressed = [...new Set(tests.filter((t) => t.change === "regressao").map((t) => String(t.module || "Geral")))];
      impact = analyzeImpact(changedModules(novelties, regressed, modOf), graph, excludedModules);
      for (const i of impact.slice(0, 8)) warnings.push(`Impacto: ${impactMessage(i)}`);
      if (impact.length > 8) warnings.push(`Impacto: mais ${impact.length - 8} módulo(s) com possível efeito — veja o bloco "Impacto entre módulos".`);
    } catch { /* extra: nunca derruba a rodada */ }
  }
  if (opts.rerunOnly) warnings.push("Reexecução dos testes salvos: não explorei o sistema de novo. Rode o Autopilot normal para aprender o que mudou.");

  // eficácia de quem explorou (robô x IA): números simples e comparáveis entre rodadas
  const efficacy = {
    explorer: aiExplore ? "ia" : "robo",
    durationMs: Date.now() - new Date(run.createdAt).getTime(),
    pages: pages.length,
    clicks: crawl.pages.reduce((a: number, p: PageFinding) => a + (p.interactions?.length || 0), 0),
    formsFilled: crawl.pages.reduce((a: number, p: PageFinding) => a + (p.flow?.length || 0), 0),
    modals: crawl.pages.reduce((a: number, p: PageFinding) => a + (p.interactions || []).filter((i) => i.modal).length, 0),
    newScreens: novelties ? novelties.newPages.length : 0,
    tests: tests.length,
    passed: tests.filter((t: any) => t.status === "PASSED").length,
    systemFailures: tests.filter((t: any) => t.category === "sistema").length,
    testFailures: tests.filter((t: any) => t.category === "teste").length,
    envFailures: tests.filter((t: any) => t.category === "ambiente").length,
    aiCalls,
  };
  // janelas descobertas ao clicar (título e campos) e ligações entre ações ("para ter X, antes Y")
  const modals = opts.rerunOnly
    ? prevReport?.modals || []
    : crawl.pages.flatMap((p: PageFinding) => (p.interactions || []).filter((i) => i.modal).map((i) => ({ path: pathOfUrl(p.url), trigger: i.label, title: i.modal!.title, fields: i.modal!.fields })));
  let links: any = prevReport?.links || null;
  if (!opts.rerunOnly && !apiOnly) {
    try {
      const cs = await prisma.testCase.findMany({ where: { projectId: project.id, status: { not: "DEPRECATED" } }, select: { title: true, preconditions: true, steps: true } });
      const kbL = buildKnowledge(crawl.pages, baseUrl);
      const useAI = hasLLM() && opts.ai !== false;
      if (useAI) aiCalls++;
      const built = await buildSystemLinks(
        { cases: cs as any[], screens: kbL.pages.map((p) => ({ path: p.path, title: p.title || "", fields: p.fields.map((f: any) => f.label || f.name || f.placeholder).filter(Boolean) })), menu: kbL.menu.map((m: any) => m.label), profiles: await loadCredentials(project as any).then((c: any[]) => c.map((x) => x.profile)).catch(() => []), rules: memory.rules.map((r) => r.text), modals },
        useAI
      );
      links = built;
      efficacy.aiCalls = aiCalls;
    } catch { /* extra: nunca derruba a rodada */ }
  }

  // IA "juíza" + casos novos: achados com evidência e certeza; só a pessoa decide (aprovar/descartar). Nunca muda o status do teste.
  type AIFinding = { fp: string; testCaseId: string; key: string; title: string; module: string; verdict: Verdict; reused: boolean; kind: "resultado" | "tela" };
  const aiFindings: AIFinding[] = [];
  let aiCases: NewCase[] = [];
  const aiJudgeOn = hasLLM() && opts.ai !== false && !apiOnly;
  if (aiJudgeOn) {
    try {
      const rulesTxt = memory.rules.map((r) => r.text);
      const past = await loadVerdicts(project.id);
      let judged = 0;
      for (let i = 0; i < saved.length && judged < 25; i++) {
        const t: any = tests[i];
        const steps = ((saved[i].tc.steps as any[]) || []).filter((x) => x && (x.action || x.expected));
        if (t.status !== "PASSED" || !steps.some((x) => String(x.expected || "").trim())) continue;
        const text = loadFinalText(t.evidenceUrl);
        if (text.length < 20) continue;
        const hash = textHash(text);
        const old = past.get(saved[i].tc.id);
        let verdict: Verdict | null = old && old.hash === hash ? old.verdict : null;
        const reused = !!verdict;
        if (!verdict) {
          await setPhase(runId, `IA conferindo os resultados (${judged + 1}/25)…`).catch((e) => { if (e instanceof CancelledError) throw e; });
          verdict = await judgeCase({ title: t.title, steps, screenText: text, rules: rulesTxt });
          if (verdict) { aiCalls++; judged++; await saveVerdict(project.id, saved[i].tc.id, hash, verdict); }
        }
        if (verdict && verdict.verdict === "falha" && verdict.confidence >= 0.6) {
          const fp = fingerprint("ia-juiz", saved[i].tc.id, verdict.evidence || verdict.reason);
          if (memory.ignored.has(fp)) { suppressed++; continue; } // já marcado como falso alarme
          aiFindings.push({ fp, testCaseId: saved[i].tc.id, key: t.key, title: t.title, module: t.module, verdict, reused, kind: "resultado" });
        }
      }
      if (aiFindings.length) warnings.push(`IA juíza: ${aiFindings.length} teste(s) passaram no robô, mas a tela final parece contradizer o esperado ou uma regra — veja "Achados da IA" (aprove ou descarte; nada vira bug sozinho).`);
      if (!opts.rerunOnly) {
        const kbN = buildKnowledge(crawl.pages, baseUrl);
        const existing = await prisma.testCase.findMany({ where: { projectId: project.id, status: { not: "DEPRECATED" } }, select: { title: true } });
        aiCases = await proposeNewCases(
          kbN.pages.map((p: any) => ({ path: p.path, title: p.title || "", fields: p.fields.map((f: any) => f.label || f.name || f.placeholder).filter(Boolean) })),
          (existing as any[]).map((x) => x.title), rulesTxt, await loadCredentials(project as any).then((c: any[]) => c.map((x) => x.profile)).catch(() => [])
        ).catch(() => []);
        if (aiCases.length) { aiCalls++; warnings.push(`IA: ${aiCases.length} caso(s) novo(s) sugerido(s) (negativos, de limite e de permissão) — veja "Casos novos da IA".`); }
      }
      efficacy.aiCalls = aiCalls;
    } catch { /* extra: nunca derruba a rodada */ }
  }

  await prisma.autopilotRun.update({
    where: { id: runId },
    data: {
      status: "COMPLETED",
      phase: "Concluído",
      pagesFound: pages.length,
      totalTests: tests.length,
      passed,
      failed,
      finishedAt: new Date(),
      report: {
        pages,
        map,
        novelties,
        tests,
        apiTests: apiCount,
        regressions: tests.filter((t) => t.change === "regressao").length,
        fixed: tests.filter((t) => t.change === "corrigido").length,
        newTests: tests.filter((t) => t.change === "novo").length,
        obsolete,
        scope: { excluded: savedExcluded, skipped: skippedByScope.length, autoIncluded },
        impact,
        learned,
        learnedFromCases: fromCases.fields,
        recordedTests: recordedCount,
        compiled,
        intelligence: opts.rerunOnly ? prevReport?.intelligence || null : { ...intelligence, suppressed, rules: memory.rules.length },
        security: opts.rerunOnly ? prevReport?.security || null : security,
        access: opts.rerunOnly ? prevReport?.access || null : access,
        permissions: opts.rerunOnly ? prevReport?.permissions || null : permissions,
        coverage: opts.rerunOnly ? prevReport?.coverage || null : computeCoverage(pages as any, tests as any, baseUrl),
        variations: variations.length,
        trigger: opts.trigger || "manual",
        profile: profile || null,
        noWrites: !!opts.noWrites,
        efficacy,
        aiFindings,
        aiCases,
        modals,
        links,
        ownData,
        guided: crawl.guided || prevReport?.guided || null,
        crud: crudRows,
        warnings,
      },
    },
  });

  // rodada automática (horário/link): marca os bugs que ela abriu ou reabriu, para saber de onde vieram
  await markAutomaticBugs(runId).catch(() => 0);

  if (proposedCount) warnings.push(`Aprendizado: o robô tem ${proposedCount} sugestão(ões) nova(s) do que observou — aceite ou recuse em "Memória do robô".`);

  // Aviso só do que importa: regressão ou teste novo falhando (não repete falha antiga todo dia)
  const attention = tests.filter((t) => t.status !== "PASSED" && (t.change === "regressao" || t.change === "novo"));
  if (attention.length > 0) {
    const regs = tests.filter((t) => t.change === "regressao").length;
    const lines = attention.slice(0, 5).map((t) => `• ${t.title}`).join("\n");
    await notifySlack(
      project.id,
      `🤖 QA Autopilot — ${project.name}: ${passed}/${tests.length} testes passaram.${regs ? ` ⚠ ${regs} regressão(ões)!` : ""}\n${lines}${attention.length > 5 ? `\n… e mais ${attention.length - 5}` : ""}`
    ).catch(() => {});
  }
}

/** Páginas que valem teste: carregaram (sem erro de navegação) e não são só um redirecionamento vazio. */
function isTestablePage(p: PageFinding): boolean {
  return !p.consoleErrors.some((e) => e.startsWith("Erro ao navegar até a página"));
}

/** Rodadas que ficaram "RUNNING" porque o servidor reiniciou. */
export async function failStaleRuns(): Promise<void> {
  await prisma.autopilotRun
    .updateMany({
      where: { status: "RUNNING" },
      data: { status: "FAILED", errorMessage: "O servidor reiniciou durante a rodada. Rode de novo.", finishedAt: new Date() },
    })
    .catch(() => {});
}
