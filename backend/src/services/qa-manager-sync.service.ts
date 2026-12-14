/**
 * Envia o que o Autopilot gerou para o QA Manager (produto separado), pela API dele:
 * projeto → módulos → casos de teste → ciclo com o resultado de cada caso → bugs.
 * Tudo que o robô cria leva a tag (padrão QA-AUTO) e fica registrado aqui; só isso pode ser editado ou apagado depois.
 */
import { detectEnvLabel, sameEnv } from "./env-label";
import { fixedElsewhere, fixedElsewhereNote } from "./fixed-elsewhere";
import { enrichSteps, stepsAsText } from "./case-enricher";
import { compareFailure, HISTORY_HEADER } from "./bug-history";
import { storageEnabled, isStoredUrl, deleteByUrl, keepDaysAfterClose } from "./evidence-storage";
import { prisma } from "../config/db";
import { encryptSecret, revealSecret } from "../utils/secret";
import { getAutoTag } from "./own-data";
import { gatherKnowledge } from "./knowledge-doc.service";
import { buildKnowledgePayloads, type RunFacts } from "./knowledge-payload";
import { pickProjectByQm } from "./qm-project-match";

type Link = {
  /** projeto que JÁ existe no QA Manager (ex.: o do PTHI); sem isso o robô cria o próprio projeto com a tag */
  targetProjectId?: number;
  targetProjectName?: string;
  apiUrl: string;
  email: string;
  passwordEnc: string;
  qm: {
    projectId?: number;
    moduleIds: Record<string, number>;
    caseIds: Record<string, number>;
    cycleIds: number[];
    bugIds: Record<string, number>;
    /** quantos retestes já foram enviados (numera "Reteste #2", "#3"…) */
    retests?: number;
    /** comentários de reteste já postados (não repete se enviar a mesma rodada de novo) */
    notes?: Record<string, boolean>;
    /** bug do robô → quando o robô viu que ele está FECHADO no QA Manager (reabrir zera a contagem) */
    closedSeen?: Record<string, string>;
  };
};

const emptyQm = (): Link["qm"] => ({ moduleIds: {}, caseIds: {}, cycleIds: [], bugIds: {} });

/** Só http/https; sem usuário/senha embutidos na URL. Aceita a URL com ou sem /api no fim. */
export function normalizeApiUrl(raw: string): string {
  let u: URL;
  const text = String(raw || "").trim();
  // colar por cima do texto que já estava no campo deixa algo como "https://qa-manahttps//qa-manager-api…"
  if ((text.match(/https?:?\/\//gi) || []).length > 1 || /https?\/\//i.test(text.slice(1))) {
    throw new Error("O endereço parece ter sido colado duas vezes. Apague o campo e cole só: https://qa-manager-api.onrender.com");
  }
  try {
    u = new URL(text);
  } catch {
    throw new Error("Endereço da API inválido. Exemplo: https://qa-manager-api.onrender.com");
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error("Use um endereço http(s) sem usuário e senha.");
  return (u.origin + u.pathname).replace(/\/+$/, "").replace(/\/api$/, "");
}

async function loadLink(projectId: string): Promise<Link | null> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: "qm", name: "link" } } }).catch(() => null);
  if (!row) return null;
  const d = row.data as any;
  return { apiUrl: d.apiUrl, email: d.email, passwordEnc: d.passwordEnc, targetProjectId: d.targetProjectId, targetProjectName: d.targetProjectName, qm: { ...emptyQm(), ...(d.qm || {}) } };
}

async function saveLink(projectId: string, link: Link) {
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "qm", name: "link" } },
    create: { projectId, kind: "qm", name: "link", data: link as any, source: "manual" },
    update: { data: link as any },
  });
}

export async function saveQmConfig(projectId: string, input: { apiUrl: string; email: string; password?: string }) {
  const old = await loadLink(projectId);
  const email = String(input.email || "").trim();
  if (!email) throw new Error("Informe o e-mail do QA Manager.");
  const passwordEnc = input.password ? encryptSecret(input.password) : old?.passwordEnc || "";
  if (!passwordEnc) throw new Error("Informe a senha do QA Manager.");
  await saveLink(projectId, { apiUrl: normalizeApiUrl(input.apiUrl), email, passwordEnc, targetProjectId: old?.targetProjectId, targetProjectName: old?.targetProjectName, qm: old?.qm || emptyQm() });
}

/** Sem a senha. */
export async function getQmConfig(projectId: string) {
  const l = await loadLink(projectId);
  if (!l) return null;
  const q = l.qm;
  return {
    apiUrl: l.apiUrl,
    email: l.email,
    hasPassword: !!l.passwordEnc,
    target: l.targetProjectId ? { id: l.targetProjectId, name: l.targetProjectName || String(l.targetProjectId) } : null,
    sent: { projectId: q.projectId || null, modules: Object.keys(q.moduleIds).length, cases: Object.keys(q.caseIds).length, cycles: q.cycleIds.length, bugs: Object.keys(q.bugIds).length },
  };
}

export async function deleteQmConfig(projectId: string) {
  await prisma.testData.deleteMany({ where: { projectId, kind: "qm", name: "link" } });
}

// ---------- cliente HTTP da API do QA Manager ----------

class Qm {
  private token = "";
  constructor(private base: string) {}

  /** O QA Manager no Render demora e às vezes dorme: timeout de 60s e até 3 tentativas em falha de rede/5xx. */
  private async call(method: string, path: string, body?: unknown): Promise<any> {
    let lastErr: Error = new Error("sem resposta");
    for (let attempt = 1; attempt <= 3; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.base}/api${path}`, {
          method,
          headers: { "Content-Type": "application/json", ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(60000),
        });
      } catch (e: any) {
        lastErr = new Error(`Não consegui conectar em ${this.base} (${e?.cause?.code || e?.message || "sem resposta"}). Se o servidor estava dormindo (Render), tente de novo em 1 minuto.`);
        if (attempt < 3) await new Promise((r) => setTimeout(r, 3000 * attempt));
        continue;
      }
      if (res.status >= 502 && res.status <= 504 && attempt < 3) { await new Promise((r) => setTimeout(r, 3000 * attempt)); continue; }
      if (res.status === 204) return null;
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) throw new Error(`${method} ${path}: ${json?.error || json?.message || "HTTP " + res.status}`);
      return json?.data ?? json;
    }
    throw lastErr;
  }

  async login(email: string, password: string) {
    const d = await this.call("POST", "/users/login", { email, password });
    this.token = d?.token;
    if (!this.token) throw new Error("Login recusado pelo QA Manager (confira e-mail e senha).");
  }
  get = (p: string) => this.call("GET", p);
  post = (p: string, b: unknown) => this.call("POST", p, b);
  put = (p: string, b: unknown) => this.call("PUT", p, b);
  del = (p: string) => this.call("DELETE", p);
}

async function connect(link: Link): Promise<Qm> {
  const qm = new Qm(link.apiUrl);
  await qm.login(link.email, revealSecret(link.passwordEnc));
  return qm;
}

/** Projetos que já existem no QA Manager (para escolher o do PTHI, por exemplo). */
export async function listQmProjects(projectId: string): Promise<{ id: number; name: string }[]> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  const qm = await connect(link);
  const d: any = await qm.get("/projects");
  const arr: any[] = Array.isArray(d) ? d : Array.isArray(d?.projects) ? d.projects : Array.isArray(d?.items) ? d.items : [];
  return arr.filter((p) => p?.id && p?.name).map((p) => ({ id: Number(p.id), name: String(p.name) }));
}

/** Escolhe um projeto que já existe no QA Manager como destino (null = voltar a criar o projeto do robô). */
export async function setQmTarget(projectId: string, target: { id: number; name?: string } | null): Promise<void> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  if (target) {
    const qm = await connect(link);
    const p: any = await qm.get(`/projects/${target.id}`).catch(() => null);
    if (!p) throw new Error("Esse projeto não existe mais no QA Manager.");
    link.targetProjectId = Number(target.id);
    link.targetProjectName = String(p.name || target.name || target.id);
  } else {
    link.targetProjectId = undefined;
    link.targetProjectName = undefined;
  }
  await saveLink(projectId, link);
}

/** Testa o login (para o botão "Testar conexão"). */
export async function testQmConnection(projectId: string): Promise<void> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  await connect(link);
}

/** Projeto do Autopilot que corresponde a um projeto do QA Manager (pelo vínculo de envio ou pelo nome). */
export async function findProjectByQm(qmId: number | undefined, name: string): Promise<{ projectId: string | null; by: "link" | "name" | null }> {
  const rows: any[] = await prisma.testData.findMany({ where: { kind: "qm", name: "link" } }).catch(() => []);
  const links = rows.map((r) => ({ projectId: String(r.projectId), targetProjectId: r.data?.targetProjectId ?? null, qmProjectId: r.data?.qm?.projectId ?? null }));
  const projects: any[] = await prisma.project.findMany({ select: { id: true, name: true } }).catch(() => []);
  return pickProjectByQm(links, projects.map((p) => ({ id: String(p.id), name: String(p.name) })), qmId, name);
}

/** Resumo da última rodada concluída (para o chat do QA Manager responder sobre ela). null se não houver. */
async function latestRunFacts(projectId: string): Promise<RunFacts | null> {
  const run: any = await prisma.autopilotRun.findFirst({ where: { projectId, status: "COMPLETED" }, orderBy: { createdAt: "desc" } }).catch(() => null);
  if (!run) return null;
  const rep: any = run.report || {};
  const tests: any[] = Array.isArray(rep.tests) ? rep.tests : [];
  return {
    at: run.finishedAt || run.createdAt,
    pagesFound: Number(run.pagesFound || 0),
    totalTests: Number(run.totalTests || tests.length || 0),
    passed: Number(run.passed || 0),
    failed: Number(run.failed || 0),
    failedTests: tests.filter((t) => t?.status === "FAILED").slice(0, 60).map((t) => ({ title: String(t.title || ""), module: String(t.module || "") })),
    map: rep.map && Array.isArray(rep.map.pages) ? rep.map : null,
  };
}

/**
 * Envia ao QA Manager o que o robô aprendeu (regras, campos, telas públicas, falsos alarmes e casos) para o chat de ajuda
 * responder sobre o projeto. Vai para o projeto escolhido no QA Manager; reenviar substitui o texto anterior.
 */
export async function sendKnowledgeToQm(projectId: string): Promise<{ qmProjectId: number; titles: string[] }> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  const qmProjectId = link.targetProjectId || link.qm.projectId;
  if (!qmProjectId) throw new Error("Escolha o projeto do QA Manager (por exemplo, o PTHI) antes de enviar o entendimento.");
  const items = buildKnowledgePayloads(await gatherKnowledge(projectId), await latestRunFacts(projectId));
  if (!items.length) throw new Error("O robô ainda não aprendeu nada neste projeto: ensine regras, confirme campos ou gere casos antes de enviar.");
  const qm = await connect(link);
  for (const it of items) await qm.put(`/help/projects/${qmProjectId}/knowledge`, { source: "autopilot", title: it.title, content: it.content });
  return { qmProjectId, titles: items.map((i) => i.title) };
}

// ---------- mapeamentos ----------

const PRIORITY: Record<string, string> = { LOW: "low", MEDIUM: "medium", HIGH: "high", CRITICAL: "critical" };
const SEVERITY: Record<string, string> = { MINOR: "low", MAJOR: "high", CRITICAL: "critical", BLOCKER: "critical" };
const BUGSTATUS: Record<string, string> = { OPEN: "open", REOPENED: "open", IN_PROGRESS: "in_progress", IN_REVIEW: "in_review", RESOLVED: "fixed", CLOSED: "closed" };
const EXEC: Record<string, string> = { PASSED: "passed", FAILED: "failed", BLOCKED: "blocked", SKIPPED: "blocked", PENDING: "not_executed" };

const stepsText = (steps: unknown): string =>
  (Array.isArray(steps) ? (steps as { action?: string; expected?: string }[]) : [])
    .map((s, i) => `${i + 1}. ${s.action || ""}${s.expected ? ` → esperado: ${s.expected}` : ""}`)
    .join("\n");

/** Conteúdo do caso no QA Manager: descrição útil, passos completos e resultado esperado (nunca o genérico "deve passar"). */
export function caseContent(tc: any, key: string, profile?: string): { description: string; steps: string; expected: string } {
  const steps = enrichSteps({ title: tc.title, module: tc.module, startPath: tc.startPath, steps: tc.steps, profile });
  const expectations = steps.map((x) => x.expected).filter(Boolean);
  const clean = String(tc.title || "").replace(/^\s*QA-AUTO\s*/i, "").trim();
  const description = [
    `Caso gerado pelo QA Autopilot (chave ${key}).`,
    tc.module ? `Módulo: ${tc.module}.` : "",
    tc.type ? `Tipo: ${String(tc.type).toLowerCase()}.` : "",
    profile ? `Perfil usado: ${profile}.` : "",
    tc.preconditions ? `Pré-condições: ${tc.preconditions}` : "",
    `Objetivo: ${clean}.`,
  ].filter(Boolean).join("\n");
  return { description, steps: stepsAsText(steps), expected: expectations[expectations.length - 1] || `Comportamento correto conforme o título do caso: ${clean}.` };
}

export type SendMode = "auto" | "initial" | "retest";
export interface RetestSummary {
  against: string;
  number: number;
  fixed: { key: string; title: string }[];
  still: { key: string; title: string }[];
  newFail: { key: string; title: string }[];
  stillPassing: number;
  bugsInReview: number;
}

const keyOfTest = (t: any) => String(t.key || t.testCaseId);
/** Compara a rodada anterior com a atual, caso a caso (puro, para teste). */
export function compareRuns(prev: any[], now: any[]): Omit<RetestSummary, "against" | "number" | "bugsInReview"> {
  const before = new Map(prev.map((t) => [keyOfTest(t), String(t.status)]));
  const out = { fixed: [] as any[], still: [] as any[], newFail: [] as any[], stillPassing: 0 };
  for (const t of now) {
    const k = keyOfTest(t), b = before.get(k), n = String(t.status);
    const item = { key: k, title: String(t.title || k) };
    if (n === "PASSED") { if (b === "FAILED") out.fixed.push(item); else if (b === "PASSED") out.stillPassing++; }
    else if (n === "FAILED" && t.category !== "ambiente") { if (b === "FAILED") out.still.push(item); else out.newFail.push(item); }
  }
  return out;
}

export interface SendSummary {
  project: string;
  tag: string;
  modules: number;
  cases: { created: number; updated: number };
  cycle: string | null;
  executions: number;
  bugs: { created: number; existing: number };
  retest?: RetestSummary | null;
  warnings: string[];
}

/** Envia a última rodada concluída (ou a informada). */
/** Executa fn em até n itens ao mesmo tempo (o QA Manager no Render é lento: um por vez leva minutos). */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

export async function sendToQaManager(projectId: string, runId?: string, onProgress: (text: string) => void = () => {}, opts: { onlyNew?: boolean; mode?: SendMode } = {}): Promise<SendSummary> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro (endereço da API, e-mail e senha).");
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Projeto não encontrado.");
  const run = runId
    ? await prisma.autopilotRun.findFirst({ where: { id: runId, projectId } })
    : await prisma.autopilotRun.findFirst({ where: { projectId, status: "COMPLETED" }, orderBy: { createdAt: "desc" } });
  const tests: any[] = ((run?.report as any)?.tests || []) as any[];
  if (!run || !tests.length) throw new Error("Rode o Autopilot antes: não há resultados para enviar.");

  const tag = getAutoTag();
  const qm = await connect(link);
  const st = link.qm;
  const warnings: string[] = [];
  const sum: SendSummary = { project: "", tag, modules: 0, cases: { created: 0, updated: 0 }, cycle: null, executions: 0, bugs: { created: 0, existing: 0 }, warnings };

  // O que for criado fica registrado MESMO se o envio falhar no meio (senão "Apagar o que o robô enviou" não acha nada).
  try {
  // 1) projeto: o que você escolheu (já existe, ex.: PTHI) ou um só do robô, reaproveitado nas próximas vezes
  let qmProject: number;
  if (link.targetProjectId) {
    const target: any = await qm.get(`/projects/${link.targetProjectId}`).catch(() => null);
    if (!target) throw new Error("O projeto escolhido no QA Manager não existe mais. Escolha outro no card ou volte a \"criar um projeto do robô\".");
    qmProject = link.targetProjectId;
    sum.project = String(target.name || link.targetProjectName || qmProject);
    warnings.push(`Enviado para o projeto que já existe no QA Manager: “${sum.project}”. Só o que o robô criou (com a tag ${tag}) pode ser apagado depois; o que já era do projeto não é tocado.`);
  } else {
    const projectName = `${tag} ${project.name} — Autopilot`;
    if (st.projectId) {
      const alive = await qm.get(`/projects/${st.projectId}`).catch(() => null);
      if (!alive) st.projectId = undefined;
    }
    if (!st.projectId) {
      const p = await qm.post("/projects", { name: projectName, description: `Criado automaticamente pelo QA Autopilot (tag ${tag}). Pode ser editado ou apagado pelo robô; não misture dados reais aqui.` });
      st.projectId = p.id;
    }
    sum.project = projectName;
    qmProject = st.projectId!;
  }

  // 2) módulos (em projeto existente, reaproveita o módulo de mesmo nome em vez de duplicar)
  const plainName = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const existingMods = new Map<string, number>();
  if (link.targetProjectId) {
    try {
      const d: any = await qm.get(`/modules?project_id=${qmProject}`);
      const arr: any[] = Array.isArray(d) ? d : Array.isArray(d?.modules) ? d.modules : [];
      for (const m of arr) if (m?.id && m?.name && (m.project_id === undefined || Number(m.project_id) === qmProject)) existingMods.set(plainName(String(m.name)), Number(m.id));
    } catch {
      warnings.push("Não consegui listar os módulos do projeto no QA Manager; se já existirem módulos com o mesmo nome, podem ficar duplicados.");
    }
  }
  const modId: Record<string, number> = {};
  const modules = [...new Set(tests.map((t) => String(t.module || "Geral")))];
  for (const m of modules) {
    if (st.moduleIds[m]) { modId[m] = st.moduleIds[m]; continue; }
    const reuse = existingMods.get(plainName(m));
    if (reuse) { modId[m] = reuse; continue; } // módulo que já era do projeto: não é registrado, então nunca é apagado
    const created = await qm.post("/modules", { name: m.slice(0, 80), description: `Módulo do Autopilot (${tag})`, project_id: qmProject });
    st.moduleIds[m] = created.id;
    modId[m] = created.id;
    sum.modules++;
  }

  // 3) casos de teste (cria ou atualiza)
  const cases = await prisma.testCase.findMany({ where: { id: { in: tests.map((t) => t.testCaseId).filter(Boolean) } } });
  const byId = new Map(cases.map((c: any) => [c.id, c]));
  const qmCase = new Map<string, number>();
  // casos que já estão no QA Manager (mesmo sem registro local): reconhece pela chave na descrição e não cria cópia
  try {
    const dd: any = await qm.get(`/test-cases?project_id=${qmProject}&limit=9999`);
    const list: any[] = Array.isArray(dd) ? dd : Array.isArray(dd?.data) ? dd.data : Array.isArray(dd?.items) ? dd.items : [];
    for (const c of list) {
      const k = (String(c?.description || "").match(/\(chave ([^)]+)\)/) || [])[1];
      if (k && !st.caseIds[k] && String(c.title || "").toLowerCase().startsWith(tag.toLowerCase())) st.caseIds[k] = Number(c.id);
    }
  } catch {
    warnings.push("Não consegui conferir os casos que já existem no QA Manager; se houver cópias de envios antigos, use “Apagar duplicados do robô”.");
  }
  let skippedExisting = 0;
  let doneCases = 0;
  await pool(tests, 3, async (t) => {
    const tc: any = byId.get(t.testCaseId);
    if (!tc) return;
    const key = String(t.key || tc.id);
    const content = caseContent(tc, key, (run.report as any)?.profile || undefined);
    const body = {
      module_id: modId[String(t.module || "Geral")],
      title: `${tag} ${tc.title}`.slice(0, 200),
      description: content.description,
      steps: content.steps,
      expected_result: content.expected,
      priority: PRIORITY[String(tc.priority)] || "medium",
    };
    try {
      if (st.caseIds[key] && opts.onlyNew) {
        skippedExisting++; // já existe lá: não mexe, só usa no ciclo
      } else if (st.caseIds[key]) {
        await qm.put(`/test-cases/${st.caseIds[key]}`, body);
        sum.cases.updated++;
      } else {
        const c = await qm.post("/test-cases", body);
        st.caseIds[key] = c.id;
        sum.cases.created++;
      }
      qmCase.set(key, st.caseIds[key]);
    } catch (e: any) {
      warnings.push(`Caso "${tc.title}": ${String(e.message).slice(0, 120)}`);
      delete st.caseIds[key];
    }
    onProgress(`Enviando casos de teste (${++doneCases}/${tests.length})`);
  });
  if (skippedExisting) warnings.push(`${skippedExisting} caso(s) já existiam no QA Manager e não foram alterados (só os novos foram criados).`);
  await saveLink(projectId, link).catch(() => {});
  if (!qmCase.size) throw new Error("Nenhum caso foi aceito pelo QA Manager. " + (warnings[0] || ""));

  // reteste: a rodada anterior que cobre os mesmos casos (mesmo perfil) é a base da comparação
  const mode: SendMode = opts.mode || "auto";
  const runEnv = detectEnvLabel((run as any).startUrl, (run as any).options?.envLabel);
  let retest: RetestSummary | null = null;
  let prevTests: any[] = [];
  let fixedMap = new Map<string, any>();
  if (mode !== "initial") {
    const keys = new Set(tests.map(keyOfTest));
    const wantProfile = (run as any).options?.profile ?? null;
    const prevRuns = await prisma.autopilotRun.findMany({ where: { projectId, status: "COMPLETED", createdAt: { lt: run.createdAt } }, orderBy: { createdAt: "desc" }, take: 40 }).catch(() => [] as any[]);
    // 1ª passada: rodada anterior do MESMO ambiente. 2ª: se não houver, a mais recente de outro ambiente
    // (o código costuma subir de staging para homologação, então o que foi corrigido lá importa aqui).
    for (const pass of [0, 1]) {
      for (const pr of prevRuns as any[]) {
        if (retest) break;
        const pt: any[] = (pr.report?.tests || []) as any[];
        if (!pt.length) continue;
        if (wantProfile && (pr.options?.profile ?? null) && pr.options.profile !== wantProfile) continue;
        const prEnv = detectEnvLabel(pr.startUrl, pr.options?.envLabel);
        if (pass === 0 && !sameEnv(runEnv, prEnv)) continue;
        const overlap = pt.filter((t) => keys.has(keyOfTest(t))).length;
        if (overlap && overlap >= Math.min(keys.size, pt.length) * 0.3) {
          prevTests = pt;
          st.retests = (st.retests || 0) + 1;
          const cross = pass === 1 && prEnv && runEnv && prEnv.key !== runEnv.key;
          retest = { ...compareRuns(pt, tests), against: new Date(pr.createdAt).toLocaleString("pt-BR") + (cross ? ` (ambiente ${prEnv!.label})` : ""), number: st.retests, bugsInReview: 0 };
          if (cross) warnings.push(`Não havia rodada anterior em ${runEnv!.label}; comparei com a de ${prEnv!.label}. O que já falhava lá não é "falha nova" aqui.`);
        }
      }
      if (retest) break;
    }
    fixedMap = fixedElsewhere(prevRuns as any[], runEnv, tests);
    if (fixedMap.size && runEnv) warnings.push(`${fixedMap.size} falha(s) já corrigida(s) em outro ambiente e ainda presente(s) em ${runEnv.label} (correção possivelmente não publicada aqui).`);
    if (!retest && mode === "retest") warnings.push("Não achei uma rodada anterior com os mesmos casos para comparar; enviei como rodada inicial.");
  }
  sum.retest = retest;

  // 4) ciclo da rodada, com o resultado de cada caso
  const when = new Date(run.createdAt).toLocaleString("pt-BR");
  const fixedText = fixedMap.size && runEnv ? `\n\nJÁ CORRIGIDO EM OUTRO AMBIENTE (ainda falha em ${runEnv.label}):\n${[...fixedMap.entries()].slice(0, 15).map(([k, f]) => `- ${String(tests.find((x: any) => keyOfTest(x) === k)?.title || k).slice(0, 90)} (corrigido em ${f.env.label})`).join("\n")}` : "";
  const envTag = runEnv ? ` ${runEnv.label}` : "";
  const cycleName = retest ? `${tag}${envTag} Reteste #${retest.number} — ${when}` : `${tag}${envTag} Rodada ${when}`;
  const retestText = retest
    ? `\n\nRETESTE da rodada de ${retest.against}:\n- Passaram agora (ficam EM REVISÃO para o QA validar): ${retest.fixed.length}\n- Continuam falhando: ${retest.still.length}\n- Falhas novas: ${retest.newFail.length}\n- Seguem passando: ${retest.stillPassing}`
    : "";
  // o que o robô criou no sistema testado (ex.: uma startup nova) vai na descrição do ciclo, para você conferir lá
  const rep: any = run.report || {};
  const made: any[] = Array.isArray(rep.ownData?.found) ? rep.ownData.found : [];
  const crudLines = (Array.isArray(rep.crud) ? rep.crud : []).slice(0, 12).map((c: any) => {
    let path = c.url;
    try { path = new URL(c.url).pathname; } catch { /* mantém */ }
    return `- ${path}: criar/ler ${c.read} item(ns); editar ${c.update}; excluir ${c.remove}`;
  });
  const madeText = made.length
    ? `\n\nCriado pelo robô no sistema testado (tag ${tag}) — ${made.length} item(ns):\n${made.slice(0, 15).map((i: any) => `- ${String(i.text).slice(0, 80)}`).join("\n")}${made.length > 15 ? `\n… e mais ${made.length - 15}` : ""}${rep.ownData?.deleted ? `\n(${rep.ownData.deleted} já foram apagados no fim da rodada.)` : ""}`
    : "";
  const crudText = crudLines.length ? `\n\nCRUD por tela:\n${crudLines.join("\n")}` : "";
  const cycle = await qm.post("/cycles", { name: cycleName, description: `${retest ? "Reteste" : "Rodada"} do QA Autopilot (${run.id}).${runEnv ? `\nAmbiente testado: ${runEnv.label}.` : ""}${fixedText}${retestText}${madeText}${crudText}`.slice(0, 3000), version: null, project_id: qmProject });
  st.cycleIds.push(cycle.id);
  await saveLink(projectId, link).catch(() => {});
  onProgress("Criando o ciclo e as execuções");
  sum.cycle = cycleName;
  const ids = [...qmCase.values()];
  // o QA Manager insere um por vez: 374 de uma vez estoura o tempo. Em lotes pequenos, conferindo o que já entrou.
  const execOf = new Map<number, number>();
  const loadExecs = async () => {
    const execs: any[] = (await qm.get(`/cycles/${cycle.id}/executions`)) || [];
    for (const e of execs) if (!execOf.has(Number(e.test_case_id))) execOf.set(Number(e.test_case_id), Number(e.id));
  };
  for (let pass = 0; pass < 3; pass++) {
    const missing = ids.filter((id) => !execOf.has(Number(id)));
    if (!missing.length) break;
    for (let i = 0; i < missing.length; i += 20) {
      onProgress(`Criando execuções no ciclo (${Math.min(i + 20, missing.length)}/${missing.length})`);
      try { await qm.post(`/cycles/${cycle.id}/executions`, { test_case_ids: missing.slice(i, i + 20) }); }
      catch (e: any) { warnings.push(`Execuções do ciclo: ${String(e.message).slice(0, 100)}`); }
    }
    await loadExecs().catch((e: any) => warnings.push(`Não consegui listar as execuções do ciclo: ${String(e.message).slice(0, 100)}`));
  }
  if (!execOf.size) throw new Error("O ciclo foi criado, mas o QA Manager não aceitou as execuções (" + (warnings[warnings.length - 1] || "sem detalhe") + ").");

  onProgress("Enviando bugs");
  // 5) bugs abertos pelo robô para esses casos
  // só bugs de testes que FALHARAM nesta rodada (bug de rodada antiga cujo teste já passou não é enviado)
  const failedIds = tests.filter((t) => t.status === "FAILED" && t.category !== "ambiente").map((t) => t.testCaseId).filter(Boolean);
  const bugs = await prisma.bug.findMany({ where: { testCaseId: { in: failedIds } }, orderBy: { createdAt: "asc" } });
  const latestBugOfCase = new Map<string, string>();
  for (const b of bugs as any[]) latestBugOfCase.set(String(b.testCaseId), b.id);
  const bugOfCase = new Map<string, number>();
  // bugs do robô que já estão no QA Manager (mesmo título e caso): reaproveita em vez de criar outro
  const existingBugs = new Map<string, number>();
  try {
    for (const qb of await listQmBugs(qm, qmProject)) if (String(qb?.title || "").toLowerCase().startsWith(tag.toLowerCase()) && !existingBugs.has(bugKey(qb))) existingBugs.set(bugKey(qb), Number(qb.id));
  } catch { warnings.push("Não consegui conferir os bugs que já existem no QA Manager; se houver repetidos, use “Apagar bugs duplicados do robô”."); }
  /** comentário no bug do QA Manager (uma vez por rodada) */
  const noteOnce = async (qmBug: number, tag2: string, text: string) => {
    st.notes = st.notes || {};
    const k = `${tag2}:${qmBug}:${run.id}`;
    if (st.notes[k]) return;
    try { await qm.post(`/bugs/${qmBug}/comments`, { text: text.slice(0, 1800) }); st.notes[k] = true; }
    catch (e: any) { warnings.push(`Comentário no bug #${qmBug} não foi gravado: ${String(e.message).slice(0, 80)}`); }
  };
  const failStep = (b: any) => String(b.description || "").match(/Último passo concluído antes da falha:\s*([^\n]+?)\.?\n/)?.[1] || null;
  let doneBugs = 0;
  await pool(bugs as any[], 3, async (b: any) => {
    const t = tests.find((x) => x.testCaseId === b.testCaseId);
    const key = String(t?.key || b.testCaseId);
    const qmId = qmCase.get(key);
    if (!qmId) return;
    const bkey = `bug:${b.id}`;
    if (st.bugIds[bkey]) {
      bugOfCase.set(key, st.bugIds[bkey]);
      sum.bugs.existing++;
      // bug que voltou/mudou depois da correção: leva o histórico de retestes e o erro atual ao QA Manager
      if ((b.description || "").includes(HISTORY_HEADER)) {
        try {
          await qm.put(`/bugs/${st.bugIds[bkey]}`, { description: b.description, actual_result: b.actualResult || "", ...(b.status === "REOPENED" ? { status: "open" } : {}) });
        } catch (e: any) {
          warnings.push(`Histórico do bug "${String(b.title).slice(0, 60)}" não foi atualizado no QA Manager: ${String(e.message).slice(0, 100)}`);
        }
      }
      if (fixedMap.has(key) && runEnv) await noteOnce(st.bugIds[bkey], "fixedelse", fixedElsewhereNote(fixedMap.get(key)!, runEnv)).catch(() => {});
      // reteste: este bug continua sem resolver → comentário com o erro de agora e o ponto da falha
      if (retest && retest.still.some((x) => x.key === key) && latestBugOfCase.get(String(b.testCaseId)) === b.id) {
        const prevErr = prevTests.find((x) => keyOfTest(x) === key)?.error;
        const same = prevErr && t?.error ? compareFailure(String(prevErr), String(t.error)) === "mesmo" : null;
        await noteOnce(st.bugIds[bkey], "retest", [
          `Reteste #${retest.number} (${new Date().toLocaleString("pt-BR")}): continua FALHANDO.`,
          `Em que ponto: ${failStep(b) || "não identifiquei o passo exato (veja o print e o HAR do bug)"}.`,
          `Erro agora: ${String(b.actualResult || t?.error || "").replace(/\s+/g, " ").slice(0, 400)}`,
          same === true ? "É o mesmo erro da rodada anterior." : same === false ? "O erro MUDOU desde a rodada anterior." : "",
        ].filter(Boolean).join("\n"));
      }
      return;
    }
    const wantTitle = `${tag} ${b.title}`.slice(0, 200);
    const already = existingBugs.get(wantTitle.trim().toLowerCase());
    if (already) { // já existe lá (envio antigo sem registro): registra e não cria outro
      st.bugIds[bkey] = already;
      bugOfCase.set(key, already);
      sum.bugs.existing++;
      return;
    }
    try {
      const created = await qm.post("/bugs", {
        project_id: qmProject,
        title: `${tag} ${b.title}`.slice(0, 200),
        // bugs no padrão novo já trazem causa provável e correção dentro da descrição
        description: (/CAUSA PROVÁVEL E ONDE INVESTIGAR/.test(b.description || "")
          ? b.description
          : [b.description, b.probableCause ? `\nCausa provável e onde investigar:\n${b.probableCause}` : "", b.suggestedFix ? `\nCorreção sugerida:\n${b.suggestedFix}` : ""].filter(Boolean).join("\n")).replace(/ \[ap:[0-9a-f-]{36}\]/i, ""),
        steps: b.stepsToReproduce || "",
        expected_result: b.expectedResult || "",
        actual_result: b.actualResult || "",
        severity: SEVERITY[String(b.severity)] || "medium",
        priority: PRIORITY[String(b.priority)] || "medium",
        status: BUGSTATUS[String(b.status)] || "open",
        test_case_id: qmId,
        module_id: modId[String(t?.module || "Geral")],
      });
      st.bugIds[bkey] = created.id;
      bugOfCase.set(key, created.id);
      sum.bugs.created++;
      if (fixedMap.has(key) && runEnv) await noteOnce(created.id, "fixedelse", fixedElsewhereNote(fixedMap.get(key)!, runEnv)).catch(() => {});
      // o erro mudou no reteste: este bug nasceu vinculado a um anterior → relação nos dois sentidos + aviso no bug antigo
      const oldAp = String(b.description || "").match(/\[ap:([0-9a-f-]{36})\]/i)?.[1];
      const oldQm = oldAp ? st.bugIds[`bug:${oldAp}`] : undefined;
      if (oldQm) {
        try { await qm.post(`/bugs/${created.id}/relations`, { related_bug_id: oldQm }); } catch (e: any) { warnings.push(`Vínculo entre os bugs #${oldQm} e #${created.id} não foi criado: ${String(e.message).slice(0, 80)}`); }
        await noteOnce(oldQm, "linked", `O erro MUDOU no reteste (${new Date().toLocaleString("pt-BR")}). Abri o bug #${created.id} vinculado a este, com o erro atual. Este bug continua aberto para o QA decidir se o erro original ainda ocorre.`);
      }
    } catch (e: any) {
      warnings.push(`Bug "${b.title}": ${String(e.message).slice(0, 120)}`);
    }
    onProgress(`Enviando bugs (${++doneBugs}/${bugs.length})`);
  });
  await saveLink(projectId, link).catch(() => {});

  // reteste: bug cujo teste PASSOU agora vira "Em revisão" no QA Manager (o QA valida e fecha; o robô não fecha sozinho)
  if (retest && retest.fixed.length) {
    const fixedIds = tests.filter((t) => retest!.fixed.some((f) => f.key === keyOfTest(t))).map((t) => t.testCaseId).filter(Boolean);
    const inReview = await prisma.bug.findMany({ where: { testCaseId: { in: fixedIds }, status: "IN_REVIEW" } });
    await pool(inReview as any[], 3, async (b: any) => {
      const qmBug = st.bugIds[`bug:${b.id}`];
      if (!qmBug) return;
      try {
        await qm.put(`/bugs/${qmBug}`, { status: "in_review", description: b.description });
        retest!.bugsInReview++;
      } catch (e: any) {
        warnings.push(`Bug "${String(b.title).slice(0, 60)}" não foi para "Em revisão" no QA Manager: ${String(e.message).slice(0, 100)}`);
      }
    });
  }

  // por que nenhum bug foi enviado? (explica em vez de deixar o ciclo vazio sem motivo)
  if (!sum.bugs.created && !sum.bugs.existing) {
    const failedAll = tests.filter((t) => t.status === "FAILED").length;
    const envFail = tests.filter((t) => t.status === "FAILED" && t.category === "ambiente").length;
    const unfinished = tests.filter((t) => t.status === "PENDING").length;
    const noBug = failedIds.length - bugs.length;
    warnings.push(
      `Nenhum bug foi enviado nesta rodada. Testes: ${tests.length}; falharam: ${failedAll}` +
      (envFail ? `; ${envFail} falharam por ambiente/rede (não viram bug)` : "") +
      (unfinished ? `; ${unfinished} não terminaram no tempo limite (não são falha)` : "") +
      (failedIds.length && noBug > 0 ? `; ${noBug} falha(s) não têm bug aberto no Autopilot (o bug pode já ter sido fechado ou nunca criado)` : "") +
      ". O ciclo no QA Manager só lista bugs ligados às execuções dele; para ver os bugs de outras rodadas, tire o filtro de ciclo."
    );
  }

  const PT: Record<string, string> = { PASSED: "PASSOU", FAILED: "FALHOU", PENDING: "não terminou", SKIPPED: "pulado" };
  const prevOf = new Map(prevTests.map((t) => [keyOfTest(t), String(t.status)]));
  const retestNote = (t: any) => (retest ? `Reteste: antes ${PT[prevOf.get(keyOfTest(t)) || ""] || "sem resultado"} → agora ${PT[String(t.status)] || t.status}. ` : "");
  // 6) resultado de cada execução (depois dos bugs, que podem marcar "failed" sozinhos no QA Manager)
  let doneExec = 0;
  await pool(tests, 3, async (t) => {
    const key = String(t.key || t.testCaseId);
    const qmId = qmCase.get(key);
    const execId = qmId ? execOf.get(qmId) : undefined;
    if (!execId) return;
    try {
      await qm.put(`/cycles/${cycle.id}/executions/${execId}`, {
        status: EXEC[String(t.status)] || "not_executed",
        comment: t.error ? `${t.category ? `[${t.category}] ` : ""}${String(t.error).slice(0, 500)}` : null,
        bug_id: bugOfCase.get(key) || null,
        notes: `${retestNote(t)}Rodada do Autopilot ${run.id}`,
      });
      sum.executions++;
    } catch (e: any) {
      warnings.push(`Execução "${t.title}": ${String(e.message).slice(0, 100)}`);
    }
    onProgress(`Gravando resultados (${++doneExec}/${tests.length})`);
  });
  } finally {
    await saveLink(projectId, link).catch(() => {});
  }
  if (storageEnabled()) await cleanupEvidence(projectId).catch(() => {}); // aproveita o envio para limpar o que já passou do prazo
  return sum;
}

/** Apaga no QA Manager SÓ o que o robô enviou (ids registrados). Ordem: bugs, ciclos, casos, módulos, projeto. */
export async function cleanQaManager(projectId: string, what: { bugs?: boolean; cycles?: boolean; cases?: boolean } = {}): Promise<{ deleted: Record<string, number>; failed: string[] }> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  const qm = await connect(link);
  const st = link.qm;
  const deleted = { bugs: 0, cycles: 0, cases: 0, modules: 0, project: 0 };
  const failed: string[] = [];
  const kill = async (path: string, bucket: keyof typeof deleted, label: string) => {
    try {
      await qm.del(path);
      deleted[bucket]++;
      return true;
    } catch (e: any) {
      if (/404|não encontrad/i.test(String(e.message))) return true; // já não existe
      failed.push(`${label}: ${String(e.message).slice(0, 100)}`);
      return false;
    }
  };
  const w = { bugs: what.bugs !== false, cycles: what.cycles !== false, cases: what.cases !== false }; // o que NÃO for marcado fica no QA Manager (e continua registrado)
  if (w.bugs) for (const [k, id] of Object.entries(st.bugIds)) if (await kill(`/bugs/${id}`, "bugs", `bug ${id}`)) delete st.bugIds[k];
  if (w.cycles) st.cycleIds = (await Promise.all(st.cycleIds.map(async (id) => ((await kill(`/cycles/${id}`, "cycles", `ciclo ${id}`)) ? 0 : id)))).filter(Boolean) as number[];
  if (w.cases) for (const [k, id] of Object.entries(st.caseIds)) if (await kill(`/test-cases/${id}`, "cases", `caso ${id}`)) delete st.caseIds[k];
  if (w.cases) for (const [k, id] of Object.entries(st.moduleIds)) if (await kill(`/modules/${id}`, "modules", `módulo ${id}`)) delete st.moduleIds[k];
  if (st.projectId && !Object.keys(st.moduleIds).length && !Object.keys(st.caseIds).length && (await kill(`/projects/${st.projectId}`, "project", "projeto"))) st.projectId = undefined;
  await saveLink(projectId, link);
  return { deleted, failed };
}


/** Envio em segundo plano: continua mesmo se você sair da aba; a tela só consulta o andamento. */
export interface SendJob { status: "RUNNING" | "DONE" | "FAILED"; step: string; startedAt: number; summary?: SendSummary; error?: string }
const sendJobs = new Map<string, SendJob>();
export function startSendJob(projectId: string, runId?: string, onlyNew = false, mode: SendMode = "auto"): SendJob {
  const cur = sendJobs.get(projectId);
  if (cur?.status === "RUNNING") return cur;
  const job: SendJob = { status: "RUNNING", step: "Conectando ao QA Manager", startedAt: Date.now() };
  sendJobs.set(projectId, job);
  sendToQaManager(projectId, runId, (t) => { job.step = t; }, { onlyNew, mode })
    .then((sum) => { job.summary = sum; job.status = "DONE"; job.step = "Concluído"; })
    .catch((e: any) => { job.error = String(e?.message || e); job.status = "FAILED"; });
  return job;
}
/**
 * Limpeza das evidências na nuvem: bug FECHADO no QA Manager há mais de N dias (padrão 5) perde print e HAR do R2.
 * Os dias contam a partir de quando o robô viu o bug fechado; se ele for reaberto antes, a contagem zera.
 */
export async function cleanupEvidence(projectId: string, days = keepDaysAfterClose()): Promise<{ enabled: boolean; checkedClosed: number; waiting: number; bugsCleaned: number; filesDeleted: number; failed: number }> {
  const out = { enabled: storageEnabled(), checkedClosed: 0, waiting: 0, bugsCleaned: 0, filesDeleted: 0, failed: 0 };
  if (!out.enabled) return out;
  const link = await loadLink(projectId);
  if (!link?.qm.projectId) return out;
  const st = link.qm;
  const qm = await connect(link);
  const status = new Map<number, string>();
  for (const b of await listQmBugs(qm, st.projectId!)) status.set(Number(b.id), String(b.status));
  st.closedSeen = st.closedSeen || {};
  const now = Date.now();
  for (const [bkey, qmId] of Object.entries(st.bugIds)) {
    const s = status.get(Number(qmId));
    if (s === "closed") {
      out.checkedClosed++;
      if (!st.closedSeen[bkey]) st.closedSeen[bkey] = new Date(now).toISOString();
    } else delete st.closedSeen[bkey]; // reabriu (ou não está fechado): zera a contagem
  }
  for (const [bkey, since] of Object.entries(st.closedSeen)) {
    if (now - new Date(since).getTime() < days * 86400000) { out.waiting++; continue; }
    const apId = bkey.replace(/^bug:/, "");
    const bug = await prisma.bug.findUnique({ where: { id: apId } }).catch(() => null);
    if (!bug) { delete st.closedSeen[bkey]; continue; }
    const urls = ((bug as any).evidenceUrls || []).filter((u: string) => isStoredUrl(u));
    let removed = 0;
    for (const u of urls) { try { if (await deleteByUrl(u)) removed++; } catch { out.failed++; } }
    if (!urls.length) { delete st.closedSeen[bkey]; continue; }
    if (removed === urls.length) {
      const note = `(evidência removida em ${new Date().toLocaleDateString("pt-BR")}: bug fechado há mais de ${days} dia(s))`;
      const strip = (txt: string) => urls.reduce((t: string, u: string) => t.split(u).join(note), txt || "");
      await prisma.bug.update({ where: { id: apId }, data: { evidenceUrls: ((bug as any).evidenceUrls || []).filter((u: string) => !isStoredUrl(u)), description: strip((bug as any).description) } }).catch(() => {});
      try { const qb: any = await qm.get(`/bugs/${st.bugIds[bkey]}`); await qm.put(`/bugs/${st.bugIds[bkey]}`, { description: strip(String(qb?.description || "")) }); } catch { /* o link quebrado fica; só o texto não foi trocado */ }
      out.bugsCleaned++;
      out.filesDeleted += removed;
      delete st.closedSeen[bkey];
    }
  }
  await saveLink(projectId, link).catch(() => {});
  return out;
}

export const getSendJob = (projectId: string): SendJob | null => sendJobs.get(projectId) || null;


/**
 * Duplicados do robô no QA Manager: casos com a tag e o mesmo título+módulo. Mantém um por grupo (o que já está registrado,
 * senão o mais antigo) e, na confirmação, apaga os outros. Só olha casos cujo título começa com a tag. O que fica passa a ser registrado
 * (pela chave que está na descrição), para os próximos envios atualizarem em vez de criar de novo.
 */
export async function dedupeQmCases(projectId: string, tag: string, apply: boolean): Promise<{ total: number; groups: number; keep: number; remove: number; sample: string[]; deleted: number; failed: string[]; adopted: number }> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  const qm = await connect(link);
  const st = link.qm;
  const qmProj = link.targetProjectId || st.projectId;
  if (!qmProj) throw new Error("Não sei de qual projeto do QA Manager olhar. Escolha o projeto de destino ou envie uma rodada antes.");
  const d: any = await qm.get(`/test-cases?project_id=${qmProj}&limit=9999`);
  const all: any[] = Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : Array.isArray(d?.items) ? d.items : [];
  const t = tag.toLowerCase();
  const mine = all.filter((c) => String(c?.title || "").trim().toLowerCase().startsWith(t));
  const registered = new Set<number>(Object.values(st.caseIds).map(Number));
  const groups = new Map<string, any[]>();
  for (const c of mine) {
    const k = `${String(c.title).trim().toLowerCase()}|${c.module_id}`;
    (groups.get(k) || groups.set(k, []).get(k)!).push(c);
  }
  const toDelete: any[] = [];
  const kept: any[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => Number(a.id) - Number(b.id));
    const keep = list.find((c) => registered.has(Number(c.id))) || list[0];
    kept.push(keep);
    for (const c of list) if (c !== keep) toDelete.push(c);
  }
  const out = { total: mine.length, groups: groups.size, keep: kept.length, remove: toDelete.length, sample: toDelete.slice(0, 8).map((c) => String(c.title).slice(0, 90)), deleted: 0, failed: [] as string[], adopted: 0 };
  if (!apply) return out;
  await pool(toDelete, 3, async (c) => {
    try { await qm.del(`/test-cases/${c.id}`); out.deleted++; }
    catch (e: any) { if (/404|não encontrad/i.test(String(e.message))) out.deleted++; else out.failed.push(`caso ${c.id}: ${String(e.message).slice(0, 80)}`); }
  });
  // registra o que ficou (chave está na descrição) para os próximos envios atualizarem em vez de duplicar
  for (const c of kept) {
    const key = (String(c.description || "").match(/\(chave ([^)]+)\)/) || [])[1];
    if (key && !st.caseIds[key]) { st.caseIds[key] = Number(c.id); out.adopted++; }
  }
  await saveLink(projectId, link);
  return out;
}


/** Todos os bugs do projeto no QA Manager (a API entrega até 100 por página). */
async function listQmBugs(qm: Qm, qmProject: number): Promise<any[]> {
  const all: any[] = [];
  for (let page = 1; page <= 40; page++) {
    const d: any = await qm.get(`/bugs?project_id=${qmProject}&limit=100&page=${page}`);
    const arr: any[] = Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : [];
    all.push(...arr);
    if (arr.length < 100) break;
  }
  return all;
}
// o título já leva módulo e teste; o id do caso não entra (casos duplicados apagados deixam bugs com ids de caso diferentes)
const bugKey = (b: any) => String(b.title || "").trim().toLowerCase();

/** Bugs repetidos do robô no QA Manager (mesmo título): mantém um por grupo e, na confirmação, apaga os outros. Só títulos com a tag. */
export async function dedupeQmBugs(projectId: string, tag: string, apply: boolean): Promise<{ total: number; groups: number; keep: number; remove: number; sample: string[]; deleted: number; failed: string[] }> {
  const link = await loadLink(projectId);
  if (!link) throw new Error("Configure o QA Manager primeiro.");
  const qm = await connect(link);
  const st = link.qm;
  const qmProj = link.targetProjectId || st.projectId;
  if (!qmProj) throw new Error("Não sei de qual projeto do QA Manager olhar. Escolha o projeto de destino ou envie uma rodada antes.");
  const mine = (await listQmBugs(qm, qmProj)).filter((b) => String(b?.title || "").trim().toLowerCase().startsWith(tag.toLowerCase()));
  const registered = new Set<number>(Object.values(st.bugIds).map(Number));
  const openish = (b: any) => ["open", "in_progress"].includes(String(b.status));
  const groups = new Map<string, any[]>();
  for (const b of mine) (groups.get(bugKey(b)) || groups.set(bugKey(b), []).get(bugKey(b))!).push(b);
  const toDelete: any[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => Number(a.id) - Number(b.id));
    const keep = list.find((b) => registered.has(Number(b.id))) || list.find(openish) || list[0];
    for (const b of list) if (b !== keep) toDelete.push(b);
  }
  const out = { total: mine.length, groups: groups.size, keep: groups.size, remove: toDelete.length, sample: toDelete.slice(0, 8).map((b) => String(b.title).slice(0, 90)), deleted: 0, failed: [] as string[] };
  if (!apply) return out;
  await pool(toDelete, 3, async (b) => {
    try { await qm.del(`/bugs/${b.id}`); out.deleted++; }
    catch (e: any) { if (/404|não encontrad/i.test(String(e.message))) out.deleted++; else out.failed.push(`bug ${b.id}: ${String(e.message).slice(0, 80)}`); }
  });
  return out;
}
