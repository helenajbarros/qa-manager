import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AIPanel from "../components/AIPanel";
import RunHistory from "../components/RunHistory";
import { api, apiErrorMessage, downloadFile } from "../api/client";
import ExportDialog from "../components/ExportDialog";
import ShotLink from "../components/ShotLink";
import { looksLikeTestEnv } from "../utils/env";
import PermissionsCard from "../components/PermissionsCard";
import QaManagerCard from "../components/QaManagerCard";
import RetestScopeCard from "../components/RetestScopeCard";
import ProjectSelect, { useProject } from "../components/ProjectSelect";


/** Explica em português o que a falha quer dizer, a partir da mensagem de erro. */
function explainFailure(t: { error?: string; category?: string; change?: string }): string {
  const e = String(t.error || "");
  if (/HTTP\s+(4\d\d|5\d\d)/.test(e)) return `A tela carregou, mas uma chamada à API do sistema respondeu com erro (${(e.match(/HTTP\s+(\d{3})/) || [])[1]}). Isso costuma ser defeito do sistema, não do teste.`;
  if (/Erro JS|TypeError|Cannot read/.test(e)) return "A página gerou um erro de JavaScript enquanto o robô usava a tela. Costuma ser defeito do sistema.";
  if (/Resultado esperado não ocorreu/.test(e)) return "O teste fez os passos, mas o resultado esperado do caso não apareceu na tela. Veja a captura para comparar.";
  if (/Timeout|locator\./.test(e)) return "O robô não achou ou não conseguiu usar um elemento da tela (botão, campo ou menu). Pode ser tela que mudou, perfil sem acesso a esse menu ou teste desatualizado.";
  if (/acessibilidade|aria-|color-contrast|image-alt|label/.test(e)) return "Problema de acessibilidade (leitor de tela, contraste ou rótulo). Não impede o uso, mas afeta quem depende desses recursos.";
  if (/linhas que não contêm|restaura a lista/.test(e)) return "A busca ou o filtro da tabela não se comportou como esperado (resultado que não bate com o termo ou lista que não volta ao normal).";
  if (t.category === "ambiente") return "Parece problema do ambiente (servidor fora do ar, rede ou login que não funcionou), e não bug do sistema.";
  return "O teste falhou. A mensagem abaixo e a captura mostram onde.";
}

const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3333";

interface RunTest {
  testCaseId: string;
  title: string;
  module: string;
  type: string;
  status: string;
  change: "novo" | "regressao" | "corrigido" | "igual";
  category?: "ambiente" | "teste" | "sistema";
  error?: string;
  evidenceUrl?: string;
  videoUrl?: string;
  where?: { step?: number; total: number; action?: string; screen?: string; text: string };
  bugId?: string;
  bugTitle?: string;
  bugStatus?: string;
}
interface Schedule {
  enabled: boolean;
  frequency: "hourly" | "daily" | "weekly";
  hour: number;
  weekday: number;
  webhookToken: string;
  lastRunAt?: string | null;
}

interface Run {
  id: string;
  status: "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  phase?: string | null;
  pagesFound: number;
  totalTests: number;
  passed: number;
  failed: number;
  createdAt: string;
  finishedAt?: string | null;
  errorMessage?: string | null;
  options?: { profile?: string; explorer?: string; noWrites?: boolean; rerunOnly?: boolean; scopeCrawl?: boolean; editOwn?: boolean; deleteOwn?: boolean } | null;
  report?: {
    pages: { url: string; title: string; forms: number; consoleErrors: number; httpErrors: number; apiErrors?: { method: string; url: string; status: number; trigger?: string }[]; clicks?: number; screenshotUrl?: string }[];
    tests: RunTest[];
    regressions: number;
    fixed: number;
    newTests: number;
    obsolete: string[];
    learned: number;
    learnedFromCases?: number;
    recordedTests?: number;
    intelligence?: { aiEnabled: boolean; smells: { path: string; smells: { fp?: string; kind: string; severity: string; message: string; evidence: string }[] }[]; aiReview: { path: string; issues: { fp?: string; message: string; evidence: string; severity: string }[] }[]; tables?: { path: string; issues: { fp?: string; kind: string; message: string }[] }[]; suppressed?: number; rules?: number; proposed: number; rewritten: number } | null;
    security?: { fp?: string; severity: "alto" | "médio" | "baixo"; where: string; message: string }[] | null;
    access?: { profiles: string[]; matrix: { path: string; states: Record<string, string> }[]; findings: { fp?: string; severity: "alto" | "médio" | "info"; message: string }[] } | null;
    coverage?: { pagesTotal: number; pagesTested: number; percent: number; untested: string[]; byPage: { path: string; title: string; tests: number; failed: number; risk: number; level: "alto" | "médio" | "baixo"; reasons: string[] }[] } | null;
    compiled?: { translated: number; unchanged: number; e2ePending?: number; needsReview: { id: string; title: string; notes: { step: number; text: string; reason: string }[] }[] };
    apiTests?: number;
    variations?: number;
    trigger?: string;
    profile: string | null;
    noWrites?: boolean;
    warnings: string[];
    novelties?: { newPages: string[]; removedPages: string[]; newMenu: string[]; removedMenu: string[]; newFields: { page: string; field: string }[] } | null;
    map?: { pages: { path: string; title: string; fields: string[] }[]; menu: string[] } | null;
    ownData?: { tag: string; found: { url: string; text: string }[]; edited: number; deleted: number; skipped: number } | null;
    crud?: { url: string; read: number; update: string; remove: string }[];
    aiFindings?: { fp: string; title: string; module: string; verdict: { confidence: number; reason: string; evidence: string }; reused: boolean }[];
    aiCases?: { kind: string; title: string; confidence: number; steps: { action: string; expected: string }[] }[];
    permissions?: { profiles: string[]; rows: { profile: string; path: string; state: string; create: boolean; edit: boolean; remove: boolean }[]; findings: { severity: string; profile: string; path: string; message: string }[]; notes: string[] } | null;
    impact?: { changed: string; why: string[]; mayAffect: { module: string; because: string[]; outOfScope: boolean }[] }[];
  } | null;
}

const CHANGE: Record<RunTest["change"], { label: string; cls: string } | null> = {
  novo: { label: "novo", cls: "bg-sky-500/15 text-sky-300" },
  regressao: { label: "regressão", cls: "bg-red-500/20 text-red-300" },
  corrigido: { label: "corrigido", cls: "bg-emerald-500/15 text-emerald-300" },
  igual: null,
};

function Card({ label, value, tone = "text-slate-100" }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3">
      <div className={`text-2xl font-semibold ${tone}`}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

function Opt({ checked, onChange, title, hint }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <b className="font-medium text-slate-200">{title}</b>
        {hint && <span className="block text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

const safeMemory = (d: any) => ({
  ignored: Array.isArray(d?.ignored) ? d.ignored : [],
  rules: Array.isArray(d?.rules) ? d.rules : [],
  proposals: Array.isArray(d?.proposals) ? d.proposals : [],
});

export default function Autopilot() {
  const { projects, projectId, setProjectId, project, loaded, reload } = useProject();
  const [visitText, setVisitText] = useState("");
  const [visitSaved, setVisitSaved] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [open, setOpen] = useState<Run | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [maxPages, setMaxPages] = useState(10);
  const [submitForms, setSubmitForms] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [testFilter, setTestFilter] = useState<"all" | "passed" | "failed">("all");
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [accessibility, setAccessibility] = useState(true);
  const [performance, setPerformance] = useState(true);
  const [responsive, setResponsive] = useState(false);
  const [envKind, setEnvKind] = useState<"auto" | "teste" | "producao">("auto");
  const [perfBudgetMs, setPerfBudgetMs] = useState(4000);
  const [apiOnly, setApiOnly] = useState(false);
  const [deep, setDeep] = useState(true);
  const [scopeCrawl, setScopeCrawl] = useState(false);
  const [revisitAll, setRevisitAll] = useState(false);
  const [explorer, setExplorer] = useState<"robo" | "ia" | "ambos">("robo"); // quem explora/decide: robô (regras), IA ou os dois (compara)
  const [runProfile, setRunProfile] = useState(""); // "" = login padrão; "__todos__" = uma rodada por perfil
  const [allProfiles, setAllProfiles] = useState<string[]>([]);
  const [fillAndAdvance, setFillAndAdvance] = useState(true);
  const [confirmOnly, setConfirmOnly] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendEdit, setSendEdit] = useState(true);
  const [sendDelete, setSendDelete] = useState(false);
  const [autoTag, setAutoTag] = useState(() => localStorage.getItem("autoTag") || "QA-AUTO");
  useEffect(() => { localStorage.setItem("autoTag", autoTag || "QA-AUTO"); }, [autoTag]);
  const [editOwn, setEditOwn] = useState(false);
  const [deleteOwn, setDeleteOwn] = useState(false);
  const [checkAccess, setCheckAccess] = useState(false);
  const [security, setSecurity] = useState(false);
  const [genLoad, setGenLoad] = useState(true);
  const [genForms, setGenForms] = useState(true);
  const [genLogin, setGenLogin] = useState(true);
  const [hasApi, setHasApi] = useState(false);
  const [quickUrl, setQuickUrl] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [memory, setMemory] = useState<{ ignored: { id: string; fp: string; label: string }[]; rules: { id: string; text: string }[]; proposals?: { id: string; kind: string; text: string; why: string }[] }>({ ignored: [], rules: [], proposals: [] });
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  async function loadRuns(selectLatest = false) {
    if (!projectId) return;
    try {
      const { data } = await api.get(`/autopilot?projectId=${projectId}`);
      setRuns(data);
      if (selectLatest && data[0]) {
        // ao voltar de outra tela (ex.: do bug), reabre a rodada que você estava vendo, não a mais recente
        let remembered: string | null = null;
        try { remembered = sessionStorage.getItem(`autopilot:run:${projectId}`); } catch { /* sem storage */ }
        await openRun(remembered && data.some((r: { id: string }) => r.id === remembered) ? remembered : data[0].id);
      }
    } catch (err) {
      setError(apiErrorMessage(err, "Erro ao carregar as rodadas."));
    }
  }

  async function openRun(id: string) {
    const { data } = await api.get(`/autopilot/${id}`);
    setOpen(data);
    try { sessionStorage.setItem(`autopilot:run:${projectId}`, id); } catch { /* sem storage */ }
  }

  useEffect(() => {
    setOpen(null);
    setRuns([]);
    if (!projectId) return;
    loadRuns(true);
    api.get(`/autopilot/profiles?projectId=${projectId}`).then((r) => { setAllProfiles(r.data?.profiles || []); setRunProfile((cur) => (cur && cur !== "__todos__" && !(r.data?.profiles || []).includes(cur) ? "" : cur)); }).catch(() => setAllProfiles([]));
    api.get(`/autopilot/visit-screens?projectId=${projectId}`).then((r) => setVisitText((r.data?.items || []).join("\n"))).catch(() => setVisitText(""));
    api.get(`/autopilot/schedule?projectId=${projectId}`).then((r) => setSchedule(r.data)).catch(() => setSchedule(null));
    api.get(`/autopilot/memory?projectId=${projectId}`).then((r) => setMemory(safeMemory(r.data))).catch(() => {});
    api
      .get(`/test-data?projectId=${projectId}`)
      .then((r) => setHasProfile(r.data.credentials.length > 0))
      .catch(() => setHasProfile(null));
    api
      .get(`/api-spec?projectId=${projectId}`)
      .then((r) => setHasApi(!!r.data.spec))
      .catch(() => setHasApi(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // enquanto roda, atualiza sozinho
  useEffect(() => {
    window.clearInterval(timer.current);
    let onVisible: (() => void) | undefined;
    if (open?.status === "RUNNING") {
      const tick = async () => {
        try {
          const { data } = await api.get(`/autopilot/${open.id}`);
          setOpen(data);
          if (data.status !== "RUNNING") loadRuns();
        } catch {
          /* tenta de novo no próximo ciclo */
        }
      };
      timer.current = window.setInterval(tick, 3000);
      // o navegador deixa as abas em segundo plano quase paradas: ao voltar para a aba, atualiza na hora
      onVisible = () => { if (document.visibilityState === "visible") void tick(); };
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("focus", onVisible);
    }
    return () => {
      window.clearInterval(timer.current);
      if (onVisible) { document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", onVisible); }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id, open?.status]);

  useEffect(() => {
    if (!projectId) return;
    api.get("/autopilot/environment", { params: { projectId } }).then((r) => setEnvKind(r.data.kind || "auto")).catch(() => setEnvKind("auto"));
  }, [projectId]);

  async function changeEnv(kind: "auto" | "teste" | "producao") {
    setEnvKind(kind);
    try {
      await api.put("/autopilot/environment", { projectId, kind });
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui salvar o tipo de ambiente."));
    }
  }

  async function start(rerunOnly = false) {
    setError("");
    // "Cria dados" grava no sistema de verdade: só em homologação
    const writes = !rerunOnly && !confirmOnly && (fillAndAdvance || editOwn || deleteOwn || submitForms);
    if (writes && envKind === "auto" && project?.baseUrl && !looksLikeTestEnv(project.baseUrl)) {
      const ok = window.confirm(
        `Atenção: "Cria dados" vai preencher formulários e salvar dentro do sistema (${project.baseUrl}), e este endereço não parece de homologação.\n\nOs itens criados levam a tag ${autoTag || "QA-AUTO"} e o robô só edita ou apaga o que ele mesmo criou.\n\nUse só em ambiente de teste. Continuar?`
      );
      if (!ok) return;
    }
    setStarting(true);
    try {
      const { data } = await api.post("/autopilot", { projectId, maxPages, submitForms, accessibility, performance, responsive, perfBudgetMs, apiOnly: apiOnly && hasApi, deep, scopeCrawl, revisitAll, profile: runProfile && runProfile !== "__todos__" ? runProfile : undefined, profiles: runProfile === "__todos__" ? allProfiles : undefined, fillAndAdvance, autoTag, editOwn, deleteOwn, checkAccess, security, genLoad, genForms, genLogin, rerunOnly, noWrites: confirmOnly, explorer });
      setOpen(data); try { sessionStorage.setItem(`autopilot:run:${projectId}`, data.id); } catch { /* sem storage */ }
      loadRuns();
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui iniciar o Autopilot."));
    } finally {
      setStarting(false);
    }
  }

  async function sendToSystem() {
    if (!open) return;
    if (!window.confirm(`Criar de verdade no sistema?\n\nO robô repete só os casos que PASSARAM na conferência, com o mesmo perfil, e grava os itens com a tag ${autoTag}. Só use em homologação.`)) return;
    setSending(true); setError("");
    try {
      const { data } = await api.post(`/autopilot/${open.id}/send`, { editOwn: sendEdit, deleteOwn: sendDelete });
      setOpen(data); try { sessionStorage.setItem(`autopilot:run:${projectId}`, data.id); } catch { /* sem storage */ }
      loadRuns();
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui enviar ao sistema."));
    } finally {
      setSending(false);
    }
  }

  async function quickStart() {
    if (!quickUrl.trim()) return;
    setError("");
    setQuickBusy(true);
    try {
      const { data } = await api.post("/autopilot/quick", { url: quickUrl.trim(), maxPages });
      setQuickUrl("");
      setProjectId(data.projectId);
      await reload(data.projectId);
      setOpen(data.run);
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui iniciar o teste desse link."));
    } finally {
      setQuickBusy(false);
    }
  }

  async function saveSchedule(patch: Partial<Schedule> & { rotateToken?: boolean }) {
    try {
      const { data } = await api.put("/autopilot/schedule", { projectId, ...patch });
      setSchedule(data);
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui salvar o agendamento."));
    }
  }

  async function markFalseAlarm(fp: string, label: string) {
    try {
      await api.post("/autopilot/memory/ignore", { projectId, fp, label });
      setDismissed((d) => [...d, fp]);
      const r = await api.get(`/autopilot/memory?projectId=${projectId}`);
      setMemory(safeMemory(r.data));
    } catch { /* o botão só some se der certo */ }
  }

  const hookUrl = schedule ? `${API_URL}/hooks/autopilot/${schedule.webhookToken}` : "";
  function copyHook() {
    navigator.clipboard?.writeText(`curl -X POST ${hookUrl}`).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  }

  const running = open?.status === "RUNNING";
  const [cancelling, setCancelling] = useState(false);
  const cancelRun = async () => {
    if (!projectId || !window.confirm("Cancelar a rodada em andamento?")) return;
    setCancelling(true);
    try { await api.post("/autopilot/cancel", { projectId }); await loadRuns(); } catch { /* o aviso aparece na lista */ }
    setCancelling(false);
  };
  const rep = open?.report;
  const failedTests = rep?.tests?.filter((t) => t.status !== "PASSED") || []; // rodada cancelada guarda só o mapa (sem testes)
  const missingUrl = project && !project.baseUrl && !(apiOnly && hasApi);

  // Tipos de rodada prontos: só ligam/desligam as mesmas opções que já existiam em "Ajustar a rodada".
  const applyPreset = (kind: "rapida" | "completa" | "permissoes") => {
    const on = kind === "completa";
    setGenLoad(kind !== "permissoes"); setGenForms(on); setGenLogin(kind !== "permissoes");
    setDeep(on); setAccessibility(on); setPerformance(on); setResponsive(false);
    setCheckAccess(kind !== "rapida"); setSecurity(false);
    if (on && maxPages < 30) setMaxPages(30);
  };
  // Resumo do que vai acontecer, sempre calculado das opções atuais (nunca fica desatualizado).
  const willDo = [
    genLoad && "páginas abrem sem erro", genLogin && "login", genForms && "formulários", deep && "exploratório",
    checkAccess && "permissões", accessibility && "acessibilidade", performance && "performance", responsive && "celular e tablet", security && "segurança básica",
  ].filter(Boolean) as string[];
  const writeMode = envKind === "producao" ? "não grava nada (produção)" : confirmOnly ? "não grava nada no sistema (só conferir)" : "grava dados de teste no sistema";

  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-semibold mb-1">Autopilot</h1>
      <p className="text-sm text-slate-400 mb-6">
        Escolha o sistema e clique em rodar: o robô explora, gera os testes, executa tudo e mostra o que quebrou
        — e, nas próximas rodadas, o que piorou ou foi corrigido.
      </p>

      {error && <div className="mb-4 text-sm text-red-300 bg-red-950/40 border border-red-800/60 rounded-lg p-3">{error}</div>}

      {loaded && projects.length === 0 && (
        <div className="bg-slate-900 border border-indigo-500/30 rounded-2xl p-5 mb-6">
          <div className="text-sm font-medium mb-1">Comece colando o link do sistema</div>
          <div className="text-xs text-slate-500 mb-3">Eu crio o projeto, exploro, gero os testes e rodo tudo. Use só em sistemas seus ou com autorização.</div>
          <form onSubmit={(e) => { e.preventDefault(); quickStart(); }} className="flex gap-2">
            <input value={quickUrl} onChange={(e) => setQuickUrl(e.target.value)} placeholder="https://meu-sistema.com" className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500" />
            <button disabled={quickBusy || !quickUrl.trim() || running} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-medium px-5 py-2 rounded-lg text-sm">{quickBusy ? "Iniciando…" : "Testar"}</button>
          </form>
        </div>
      )}

      {projects.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6">
          <div className="flex flex-wrap items-center gap-3">
            <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
            {allProfiles.length > 0 && (
              <label className="flex items-center gap-2 text-xs text-slate-400" title="Escolha com qual login o robô explora e testa. Em “todos os perfis” ele faz uma rodada completa para cada perfil, uma depois da outra.">
                Entrar como
                <select value={runProfile} onChange={(e) => setRunProfile(e.target.value)} className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100">
                  <option value="">Login padrão</option>
                  {allProfiles.map((p) => <option key={p} value={p}>{p}</option>)}
                  {allProfiles.length > 1 && <option value="__todos__">Todos os perfis ({allProfiles.length} rodadas)</option>}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-400" title="Robô = regras, previsível e sem IA. IA = a IA escolhe onde clicar e sugere valores (precisa de chave/endereço de IA). Os dois = roda o robô e depois a IA, para comparar a eficácia.">
              Explorar com
              <select value={explorer} onChange={(e) => setExplorer(e.target.value as any)} className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100">
                <option value="robo">Robô (regras fixas)</option>
                <option value="ia">IA</option>
                <option value="ambos">Os dois (comparar)</option>
              </select>
            </label>
            <button
              onClick={() => start(false)}
              disabled={starting || running || !projectId || (!!missingUrl && !(apiOnly && hasApi))}
              className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-medium px-5 py-2 rounded-lg text-sm"
              title="Explora o sistema, aprende o que mudou, gera os testes novos e roda tudo."
            >
              {running ? "Rodando…" : starting ? "Iniciando…" : "▶ Rodar Autopilot"}
            </button>
            <button
              onClick={() => start(true)}
              disabled={starting || running || !projectId || (!!missingUrl && !(apiOnly && hasApi))}
              className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-4 py-2 rounded-lg text-sm"
              title="Só roda de novo os testes que já estão salvos no projeto, sem explorar (rápido, para conferir uma correção)."
            >
              ↻ Retestar o que já está salvo
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400">Tipo de rodada:</span>
            <button type="button" onClick={() => applyPreset("rapida")} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200" title="Só abre as telas e testa o login. Rápida, boa para conferir se o sistema está de pé.">Rápida</button>
            <button type="button" onClick={() => applyPreset("completa")} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200" title="Telas, login, formulários, exploração, permissões, acessibilidade e performance.">Completa</button>
            <button type="button" onClick={() => applyPreset("permissoes")} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200" title="Só compara o acesso de cada perfil.">Só permissões</button>
            <span className="text-slate-500">ou ajuste cada item em “Ajustar a rodada”, abaixo.</span>
          </div>
          <div className="mt-2 text-xs text-slate-400" data-testid="run-summary">
            <b className="text-slate-300">Vai fazer:</b> {willDo.length ? willDo.join(", ") : "nada marcado"} · <span className={writeMode.startsWith("grava") ? "text-amber-300" : "text-emerald-400"}>{writeMode}</span>
          </div>

          <div className="mt-3 space-y-1 text-xs">
            <div className="text-slate-500">
              <b className="text-slate-400">Rodar</b>: explora o sistema, aprende o que mudou, cria os testes novos e roda tudo. <b className="text-slate-400">Retestar</b>: repete só os testes que já estão salvos (rápido, para conferir uma correção).
            </div>
            {missingUrl && (
              <div className="text-amber-300">
                ⚠ Este projeto não tem URL. <Link to="/projects" className="underline">Defina em Projetos</Link>.
              </div>
            )}
            {hasProfile === false && (
              <div className="text-amber-300">
                ⚠ Sem acesso cadastrado: só as páginas públicas serão testadas.{" "}
                <Link to="/test-data" className="underline">Cadastrar acesso em Massa de dados</Link>.
              </div>
            )}
          </div>

          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-slate-400 text-xs">Ajustar a rodada (opcional)</summary>
            <div className="mt-3">
              <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Telas para sempre visitar</div>
              <textarea
                value={visitText}
                onChange={(e) => { setVisitText(e.target.value); setVisitSaved(false); }}
                onBlur={async () => {
                  if (!projectId) return;
                  try {
                    const r = await api.put("/autopilot/visit-screens", { projectId, items: visitText });
                    setVisitText((r.data?.items || []).join("\n"));
                    setVisitSaved(true);
                  } catch { /* sem salvar: tenta de novo ao sair do campo */ }
                }}
                rows={4}
                placeholder={"Uma por linha. Endereço ou nome do menu:\n/startups\n/editais\nEventos"}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-xs font-mono"
              />
              <div className="text-[11px] text-slate-500 mt-1">
                O robô abre estas telas em toda rodada e testa cada uma. Endereço começa com / (copie da barra do navegador); nome é o texto do menu.{visitSaved && <span className="text-emerald-400 ml-2">salvo</span>}
              </div>
            </div>
            <div className="mt-3 grid md:grid-cols-3 gap-5">
              <fieldset className="rounded-lg border border-slate-700 p-3">
                <legend className="text-xs uppercase tracking-wide text-slate-400 px-1">Tipos de teste</legend>
                <div className="grid sm:grid-cols-2 gap-2">
                  <Opt checked={genLoad} onChange={setGenLoad} title="Páginas abrem sem erro" hint="abre cada tela e confere conteúdo, tabelas e erros de carga" />
                  <Opt checked={genForms} onChange={setGenForms} title="Formulários" hint="dados válidos, campos obrigatórios e valores inválidos" />
                  <Opt checked={genLogin} onChange={setGenLogin} title="Login" hint="vazio, senha errada e válido" />
                  <Opt checked={deep} onChange={(v) => { setDeep(v); if (v && maxPages < 30) setMaxPages(30); }} title="Exploratório (menus, abas e botões)" hint="clica nos itens seguros e acusa erros de API/JS" />
                </div>
                <p className="text-[11px] text-slate-500 mt-2">Acessibilidade, performance, celular, permissões e segurança continuam em “O que verificar”, abaixo.</p>
              </fieldset>
              <fieldset className="rounded-lg border border-slate-700 p-3">
                <legend className="text-xs uppercase tracking-wide text-slate-400 px-1">O que explorar</legend>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    Páginas
                    <select value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))} className="bg-slate-800 border border-slate-700 rounded px-1.5 py-1">
                      {[5, 10, 20, 30, 40, 60].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <Opt checked={revisitAll} onChange={setRevisitAll} title="Explorar tudo de novo desde o início" hint="desligado: a rodada começa pelas telas que as rodadas anteriores ainda não conheciam e só revisita as conhecidas se sobrar limite de páginas" />
                  <Opt checked={scopeCrawl} onChange={setScopeCrawl} title="Só os módulos marcados" hint="rodada curta: pula as telas dos módulos desmarcados em “Módulos para retestar” (abaixo)" />
                  {hasApi && <Opt checked={apiOnly} onChange={setApiOnly} title="Só a API" hint="sem explorar a interface" />}
                </div>
              </fieldset>
              <fieldset className="rounded-lg border border-slate-700 p-3">
                <legend className="text-xs uppercase tracking-wide text-slate-400 px-1">O que verificar</legend>
                <div className="space-y-2">
                  <Opt checked={checkAccess} onChange={setCheckAccess} title="Permissões" hint="compara o acesso de cada perfil e de quem não está logado" />
                  <Opt checked={accessibility} onChange={setAccessibility} title="Acessibilidade" hint="regras axe" />
                  <div className="flex items-center gap-2">
                    <Opt checked={performance} onChange={setPerformance} title="Performance" hint="limite de carga" />
                    <select value={perfBudgetMs} onChange={(e) => setPerfBudgetMs(Number(e.target.value))} disabled={!performance} className="bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-xs">
                      <option value={2000}>2 s</option>
                      <option value={4000}>4 s</option>
                      <option value={8000}>8 s</option>
                    </select>
                  </div>
                  <Opt checked={responsive} onChange={setResponsive} title="Celular e tablet" hint="abre cada tela em 375×667 e 768×1024 e procura rolagem horizontal, itens cortados e botões pequenos (aumenta o tempo da rodada)" />
                  <Opt checked={security} onChange={setSecurity} title="Segurança básica" hint="cabeçalhos, cookies e XSS refletido (só leitura; só em sistemas autorizados)" />
                </div>
              </fieldset>
            </div>
            <details className="mt-4" open={!confirmOnly && envKind !== "producao"}>
              <summary className="cursor-pointer text-xs text-amber-300">Gravar dados no sistema (só em homologação) — <span className="text-slate-400">{writeMode}</span></summary>
              <div className="mt-2">
              <fieldset className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                <legend className="text-xs uppercase tracking-wide text-amber-400 px-1">Cria dados — só em homologação</legend>
                <label className="block text-xs text-slate-400 mb-2">
                  Tipo de ambiente deste projeto
                  <select value={envKind} onChange={(e) => changeEnv(e.target.value as "auto" | "teste" | "producao")} className="mt-1 block w-full max-w-xs bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100">
                    <option value="auto">Reconhecer pelo endereço (padrão)</option>
                    <option value="teste">Homologação / staging / teste — pode criar dados</option>
                    <option value="producao">Produção — nunca criar, editar nem apagar</option>
                  </select>
                  <span className="block mt-1 text-slate-500">Cada sistema usa nomes diferentes (homolog, hml, staging, qa…). Escolha aqui o que vale para este projeto. Em “Produção”, as opções abaixo ficam sem efeito.</span>
                </label>
                <div className="space-y-2">
                  <Opt checked={confirmOnly} onChange={setConfirmOnly} title="Só conferir (não grava nada no sistema)" hint="roda os testes e bloqueia qualquer gravação; depois, no relatório, “Enviar ao sistema” cria de verdade só o que passou" />
                  <Opt checked={fillAndAdvance} onChange={setFillAndAdvance} title="Preencher e avançar" hint="preenche campos e clica em Avançar, Salvar ou Enviar (o que criar leva a tag abaixo)" />
                  <Opt checked={submitForms} onChange={setSubmitForms} title="Enviar os formulários" hint="testa o envio com dados válidos" />
                  <label className="block text-xs text-slate-400 pt-1">
                    Tag do que o robô cria (para você achar no sistema)
                    <input value={autoTag} onChange={(e) => setAutoTag(e.target.value)} maxLength={24} placeholder="QA-AUTO" className="mt-1 block w-48 bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-indigo-500" />
                  </label>
                  <Opt checked={editOwn && deleteOwn && fillAndAdvance && submitForms && !confirmOnly} onChange={(v) => { setEditOwn(v); setDeleteOwn(v); setFillAndAdvance(v); setSubmitForms(v); if (v) setConfirmOnly(false); }} title="CRUD completo no sistema todo" hint="cria, confere, edita e apaga (só itens com a tag) em todas as telas, dependentes antes dos pais. Grava de verdade no sistema" />
                  <Opt checked={editOwn} onChange={setEditOwn} title="Editar o que o robô criou" hint="só itens que levam a tag acima; nada mais é alterado" />
                  <Opt checked={deleteOwn} onChange={setDeleteOwn} title="Apagar o que o robô criou" hint="no fim da rodada, só itens com a tag e com um botão de excluir próprio" />
                </div>
              </fieldset>
              </div>
            </details>
          </details>

          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-slate-400 text-xs">Testar um sistema novo (colar o link)</summary>
            <form onSubmit={(e) => { e.preventDefault(); quickStart(); }} className="mt-2 flex gap-2">
              <input value={quickUrl} onChange={(e) => setQuickUrl(e.target.value)} placeholder="https://meu-sistema.com" className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500" />
              <button disabled={quickBusy || !quickUrl.trim() || running} className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-100 px-4 py-2 rounded-lg text-sm">{quickBusy ? "Iniciando…" : "Criar e testar"}</button>
            </form>
          </details>
        </div>
      )}

      {projects.length > 0 && (memory.proposals?.length || 0) > 0 && (
        <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm flex items-center justify-between gap-3">
          <span>
            ✨ O robô aprendeu {memory.proposals?.length} coisa(s) observando o sistema e quer a sua confirmação.
          </span>
          <Link to="/teach" className="shrink-0 text-amber-200 underline">Revisar em “Ensinar o robô”</Link>
        </div>
      )}

      {projectId && projects.length > 0 && <RetestScopeCard projectId={projectId} />}
      {projectId && projects.length > 0 && <PermissionsCard projectId={projectId} />}

      <div className="mb-6 text-xs text-slate-500">
        Enviar casos ao sistema testado, Dashboard e Integrações estão em <Link to="/advanced" className="underline text-indigo-300">Avançado</Link>.
      </div>

      {schedule && projects.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl px-5 py-3 mb-6 text-sm flex flex-wrap items-center gap-2">
          <span className="font-medium">Rodar sozinho</span>
          {schedule.enabled
            ? <span className="text-emerald-400 text-xs">● ligado — {({ hourly: "a cada hora", daily: "todo dia", weekly: "toda semana" } as Record<string, string>)[schedule.frequency] || schedule.frequency}{schedule.frequency !== "hourly" ? ` às ${String(schedule.hour).padStart(2, "0")}:00` : ""}</span>
            : <span className="text-slate-500 text-xs">desligado</span>}
          <Link to="/cicd" className="ml-auto text-xs underline text-indigo-300">Configurar e ver execuções em CI/CD</Link>
        </div>
      )}

      {open && running && (
        <div className="bg-slate-900 border border-indigo-500/30 rounded-2xl p-5 mb-6">
          <div className="text-sm text-indigo-300 mb-3">{open.phase || "Trabalhando…"}</div>
          {(() => {
            const m = (open.phase || "").match(/\((\d+)\/(\d+)\)/);
            const d = m ? Number(m[1]) : 0, t = m ? Number(m[2]) : 0;
            const pctDone = t > 0 ? Math.min(100, Math.round((d / t) * 100)) : 0;
            return (
              <div className="flex items-center gap-3">
                <div className="h-1.5 flex-1 bg-slate-800 rounded-full overflow-hidden">
                  {t > 0 ? <div className="h-full bg-indigo-500 rounded-full transition-all" style={{ width: `${pctDone}%` }} /> : <div className="h-full w-1/3 bg-indigo-500 rounded-full animate-pulse" />}
                </div>
                {t > 0 && <span className="text-xs text-slate-300 tabular-nums">{d}/{t} · {pctDone}%</span>}
              </div>
            );
          })()}
          <div className="flex items-center justify-between mt-3 gap-3">
            <div className="text-xs text-slate-500">Pode sair desta tela: o agente continua rodando e o resultado fica salvo.</div>
            <button
              onClick={cancelRun}
              disabled={cancelling}
              className="shrink-0 border border-red-500/40 text-red-300 hover:bg-red-500/10 disabled:opacity-50 px-3 py-1.5 rounded-lg text-xs"
              title="Para a exploração, tira da fila os testes que ainda não começaram e interrompe as próximas rodadas (outros perfis / “os dois”)."
            >
              {cancelling ? "Cancelando…" : "■ Cancelar rodada"}
            </button>
          </div>
        </div>
      )}

      {open?.status === "CANCELLED" && (
        <div className="mb-6 text-sm text-amber-200 bg-amber-950/30 border border-amber-800/50 rounded-2xl p-4">
          Rodada cancelada. O que a exploração já tinha aprendido (telas, menus, janelas) ficou salvo em Avançado → Entendimento do sistema, mas nenhum teste foi gerado ou rodado nesta rodada. Itens que o robô já tinha criado no sistema (com a tag) continuam lá — procure pela tag para limpar.
        </div>
      )}

      {open?.status === "FAILED" && (
        <div className="mb-6 text-sm text-red-300 bg-red-950/40 border border-red-800/60 rounded-2xl p-4">
          A rodada falhou: {open.errorMessage || "erro desconhecido"}
        </div>
      )}

      {open?.status === "COMPLETED" && rep && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
            <Card label="páginas" value={open.pagesFound} />
            <Card label="testes" value={open.totalTests} />
            <Card label="passaram" value={open.passed} tone="text-emerald-400" />
            <Card label="falharam" value={open.failed} tone={open.failed ? "text-red-400" : "text-slate-100"} />
            {open.totalTests - open.passed - open.failed > 0 && <Card label="não terminaram" value={open.totalTests - open.passed - open.failed} tone="text-amber-300" />}
            <Card label="regressões" value={rep.regressions} tone={rep.regressions ? "text-red-400" : "text-slate-100"} />
          </div>

          <div className="flex flex-wrap items-center gap-3 bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3 mb-4">
            <div className="text-xs text-slate-400 flex-1 min-w-[220px]">
              Leve os testes com você: escolha Playwright, Cypress ou Python, o estilo (simples, Page Object, BDD), o idioma e o que entra no arquivo.
            </div>
            <button
              onClick={() => setExportOpen(true)}
              className="bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm px-4 py-2 rounded-lg"
            >
              ⬇ Exportar projeto de testes…
            </button>
            <button
              onClick={() => downloadFile(`/autopilot/${open.id}/report?format=pdf`, "relatorio.pdf").catch(() => setError("Não consegui gerar o relatório em PDF."))}
              className="bg-sky-700 hover:bg-sky-600 text-white text-sm px-4 py-2 rounded-lg"
              title="Resumo para entregar ao cliente: problemas por prioridade, cobertura e limitações"
            >
              📄 Relatório do cliente (PDF)
            </button>
            <button
              onClick={() => downloadFile(`/autopilot/${open.id}/report`, "relatorio.html").catch(() => setError("Não consegui gerar o relatório."))}
              className="bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm px-3 py-2 rounded-lg"
            >
              HTML
            </button>
          </div>

          <div className="text-xs text-slate-500 mb-4">
            {rep.newTests > 0 && <span className="mr-3">🆕 {rep.newTests} novo(s)</span>}
            {rep.fixed > 0 && <span className="mr-3">✅ {rep.fixed} corrigido(s)</span>}
            {rep.obsolete.length > 0 && <span className="mr-3">🗑 {rep.obsolete.length} obsoleto(s) (página sumiu)</span>}
            {!!rep.compiled?.translated && <span className="mr-3">📝 {rep.compiled.translated} caso(s) manual(is) traduzido(s)</span>}
            {!!rep.recordedTests && <span className="mr-3">🎬 {rep.recordedTests} teste(s) seu(s) reexecutado(s)</span>}
            {!!rep.apiTests && <span className="mr-3">🔌 {rep.apiTests} teste(s) de API</span>}
            {!!rep.variations && <span className="mr-3">🔀 {rep.variations} variação(ões) com valor inválido</span>}
            {rep.profile && <span>acesso: {rep.profile}</span>}
          </div>

          {rep.noWrites && (
            <div className="mb-3 bg-indigo-950/40 border border-indigo-700/50 rounded-lg p-3 text-sm flex flex-wrap items-center gap-3">
              <span className="text-indigo-200">Conferência feita: nada foi gravado no sistema. Para ver os itens dentro do PTHI, envie o que passou.</span>
              <label className="text-xs text-slate-300 flex items-center gap-1"><input type="checkbox" checked={sendEdit} onChange={(e) => setSendEdit(e.target.checked)} /> depois editar o que criou (CRUD)</label>
              <label className="text-xs text-slate-300 flex items-center gap-1"><input type="checkbox" checked={sendDelete} onChange={(e) => setSendDelete(e.target.checked)} /> depois apagar o que criou</label>
              <button onClick={sendToSystem} disabled={sending} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm px-4 py-1.5 rounded-lg">{sending ? "Enviando…" : "Enviar ao sistema (criar de verdade)"}</button>
            </div>
          )}
          {rep.warnings.map((w, i) => (
            <div key={i} className="mb-3 text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-3">⚠ {w}</div>
          ))}
          {rep.intelligence && ((rep.intelligence.tables?.length || 0) > 0 || rep.intelligence.smells.length > 0 || rep.intelligence.aiReview.length > 0 || rep.intelligence.proposed > 0 || rep.intelligence.rewritten > 0) && (
            <div className="mt-3 rounded border border-slate-600/50 bg-slate-800/40 p-3 text-sm">
              <div className="font-semibold">🧠 Inteligência {rep.intelligence.aiEnabled ? "(IA ligada)" : "(só regras)"}</div>
              {rep.intelligence.smells.map((x) => x.smells.map((m, i) => (
                <div key={x.path + i} className={`mt-1 text-xs ${m.severity === "alto" ? "text-red-300" : "text-amber-300"}`}>● <span className="font-mono">{x.path}</span> — {m.message} <span className="opacity-70">“{m.evidence}”</span>{m.fp && !dismissed.includes(m.fp) && <button className="ml-2 underline opacity-70 hover:opacity-100" onClick={() => markFalseAlarm(m.fp as string, x.path + ": " + m.message)}>falso alarme</button>}</div>
              )))}
              {rep.intelligence.tables?.map((x) => x.issues.map((m, i) => (
                <div key={"tb" + x.path + i} className="mt-1 text-xs text-amber-300">▦ <span className="font-mono">{x.path}</span> — {m.message}{m.fp && !dismissed.includes(m.fp) && <button className="ml-2 underline opacity-70 hover:opacity-100" onClick={() => markFalseAlarm(m.fp as string, x.path + ": " + m.message)}>falso alarme</button>}</div>
              )))}
              {rep.intelligence.aiReview.map((x) => x.issues.map((m, i) => (
                <div key={"ai" + x.path + i} className="mt-1 text-xs text-sky-300">🤖 <span className="font-mono">{x.path}</span> — {m.message} <span className="opacity-70">“{m.evidence}”</span>{m.fp && !dismissed.includes(m.fp) && <button className="ml-2 underline opacity-70 hover:opacity-100" onClick={() => markFalseAlarm(m.fp as string, x.path + ": " + m.message)}>falso alarme</button>}</div>
              )))}
              {rep.intelligence.proposed > 0 && <div className="mt-1 text-xs">✨ {rep.intelligence.proposed} caso(s) novo(s) sugeridos pela IA (tag ia-sugerido) — revise em Casos de teste.</div>}
              {rep.intelligence.rewritten > 0 && <div className="mt-1 text-xs">✍️ {rep.intelligence.rewritten} caso(s) seu(s) entendidos depois de a IA reescrever os passos (tag ia-reescrito).</div>}
            </div>
          )}
          {rep.access && (
            <div className="mt-3 rounded border border-slate-600/50 bg-slate-800/40 p-3 text-sm">
              <div className="font-semibold">🔐 Permissões ({rep.access.profiles.join(", ")})</div>
              {rep.access.findings.length === 0 && <div className="mt-1 text-xs text-emerald-300">Nada suspeito encontrado.</div>}
              {rep.access.findings.map((f, i) => (
                <div key={i} className={`mt-1 text-xs ${f.severity === "alto" ? "text-red-300" : f.severity === "médio" ? "text-amber-300" : "opacity-80"}`}>● {f.message}{f.fp && !dismissed.includes(f.fp) && <button className="ml-2 underline opacity-70 hover:opacity-100" onClick={() => markFalseAlarm(f.fp as string, f.message)}>falso alarme</button>}</div>
              ))}
            </div>
          )}
          {rep.security && (
            <div className="mt-3 rounded border border-slate-600/50 bg-slate-800/40 p-3 text-sm">
              <div className="font-semibold">🛡️ Segurança ({rep.security.length} achado(s))</div>
              {rep.security.length === 0 && <div className="mt-1 text-xs text-emerald-300">Nada encontrado nas verificações básicas.</div>}
              {rep.security.map((f, i) => (
                <div key={i} className={`mt-1 text-xs ${f.severity === "alto" ? "text-red-300" : f.severity === "médio" ? "text-amber-300" : "opacity-80"}`}>● [{f.severity}] {f.where}: {f.message}{f.fp && !dismissed.includes(f.fp) && <button className="ml-2 underline opacity-70 hover:opacity-100" onClick={() => markFalseAlarm(f.fp as string, f.where + ": " + f.message)}>falso alarme</button>}</div>
              ))}
            </div>
          )}
          {rep.coverage && rep.coverage.pagesTotal > 0 && (
            <div className="mt-3 rounded border border-slate-600/50 bg-slate-800/40 p-3 text-sm">
              <div className="font-semibold">🎯 Cobertura: {rep.coverage.pagesTested} de {rep.coverage.pagesTotal} telas com teste ({rep.coverage.percent}%)</div>
              <div className="mt-1 text-xs opacity-70">Onde olhar primeiro (maior risco):</div>
              {rep.coverage.byPage.slice(0, 5).map((p) => (
                <div key={p.path} className="mt-1 text-xs">
                  <span className={p.level === "alto" ? "text-red-300" : p.level === "médio" ? "text-amber-300" : "text-emerald-300"}>● {p.level}</span>{" "}
                  <span className="font-mono">{p.path}</span> — {p.reasons.join("; ")}
                </div>
              ))}
              {rep.coverage.untested.length > 0 && <div className="mt-2 text-xs text-amber-300">Sem teste: {rep.coverage.untested.join(", ")}</div>}
            </div>
          )}
          {rep.compiled && rep.compiled.needsReview.length > 0 && (() => {
            const list = rep.compiled!.needsReview;
            const reasonOf = (r: string) => (/n[aã]o reconheci este passo/.test(r) ? "passo não reconhecido" : /resultado esperado verific/.test(r) ? "falta resultado esperado verificável" : /n[aã]o achei a tela/.test(r) ? "tela não encontrada no mapa" : "outro motivo");
            const counts = new Map<string, number>();
            for (const c of list) for (const k of new Set(c.notes.map((n) => reasonOf(n.reason)))) counts.set(k, (counts.get(k) || 0) + 1);
            const renderCase = (c: (typeof list)[number]) => (
              <div key={c.id} className="mt-2">
                <div className="font-medium">{c.title}</div>
                {c.notes.slice(0, 2).map((n, i) => (
                  <div key={i} className="ml-3 text-xs opacity-80">{n.step ? `Passo ${n.step}: “${n.text.slice(0, 140)}” — ` : ""}{n.reason}</div>
                ))}
                {c.notes.length > 2 && <div className="ml-3 text-xs opacity-60">… e mais {c.notes.length - 2} ponto(s) neste caso</div>}
              </div>
            );
            return (
              <div className="mt-3 rounded border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <div className="font-semibold text-amber-300">📝 Casos que precisam de revisão ({list.length}) — não foram executados para não passar em falso</div>
                <div className="mt-1 text-xs opacity-80">
                  {[...counts.entries()].map(([k, n]) => `${n} com ${k}`).join(" · ")}
                  {(rep.compiled!.e2ePending || 0) > 0 && ` · ${rep.compiled!.e2ePending} caso(s) [E2E] encadeado(s) aguardam os cenários individuais`}
                </div>
                {list.slice(0, 15).map(renderCase)}
                {list.length > 15 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-amber-200">Ver os outros {list.length - 15}</summary>
                    {list.slice(15).map(renderCase)}
                  </details>
                )}
              </div>
            );
          })()}
          {rep.novelties && (rep.novelties.newPages.length + rep.novelties.newMenu.length + rep.novelties.newFields.length + rep.novelties.removedPages.length + rep.novelties.removedMenu.length > 0) && (
            <div className="mb-4 text-xs text-emerald-200 bg-emerald-950/30 border border-emerald-800/50 rounded-lg p-3 space-y-1">
              <div className="font-medium">🆕 O robô aprendeu coisas novas desde a última rodada (e já testou):</div>
              {rep.novelties.newPages.length > 0 && <div>Telas novas: {rep.novelties.newPages.join(", ")}</div>}
              {rep.novelties.newMenu.length > 0 && <div>Itens de menu novos: {rep.novelties.newMenu.join(", ")}</div>}
              {rep.novelties.newFields.length > 0 && <div>Campos novos: {rep.novelties.newFields.map((f) => `${f.field} (${f.page})`).join(", ")}</div>}
              {rep.novelties.removedPages.length > 0 && <div className="text-amber-300">Telas que sumiram: {rep.novelties.removedPages.join(", ")}</div>}
              {rep.novelties.removedMenu.length > 0 && <div className="text-amber-300">Itens de menu que sumiram: {rep.novelties.removedMenu.join(", ")}</div>}
            </div>
          )}
          {rep.ownData && rep.ownData.found.length > 0 && (
            <details open className="mb-4 text-xs bg-slate-900 border border-slate-800 rounded-lg p-3">
              <summary className="cursor-pointer font-medium">🆕 Criado no sistema pelo robô ({rep.ownData.found.length} item(ns) com a tag {rep.ownData.tag}{rep.ownData.deleted ? `, ${rep.ownData.deleted} já apagado(s)` : ""})</summary>
              <ul className="mt-2 space-y-0.5 text-slate-300">
                {rep.ownData.found.slice(0, 30).map((i, k) => {
                  let path = i.url;
                  try { path = new URL(i.url).pathname; } catch { /* mantém */ }
                  return <li key={k}>{i.text} <span className="text-slate-500">— {path}</span></li>;
                })}
              </ul>
              {rep.ownData.deleted > 0 && <p className="mt-2 text-amber-300">Para ver esses itens no sistema, desmarque “Apagar o que o robô criou” antes de rodar (aqui no relatório a lista continua).</p>}
            </details>
          )}
          {!(rep.crud && rep.crud.length > 0) && (
            <div className="mb-4 text-xs bg-slate-900 border border-slate-800 rounded-lg p-3">
              <div className="font-medium mb-1">🔁 CRUD das telas (criar, ler, editar, excluir)</div>
              <p className="text-slate-400">
                {rep.noWrites
                  ? "Esta rodada foi só de conferência: nada foi gravado, então não há criar, editar nem excluir para mostrar. Use “Enviar ao sistema” (com “depois editar o que criou” marcado) para o CRUD rodar de verdade."
                  : rep.ownData
                  ? `Nenhum item com a tag ${rep.ownData.tag} apareceu nas telas, então não há o que ler, editar ou excluir. O cadastro provavelmente não chegou ao fim (veja os testes que falharam) ou a tela não lista o item.`
                  : "Não rodou nesta rodada. Para ver o CRUD: marque “Cria dados” (só em homologação) e, se quiser, “Editar o que o robô criou” e “Apagar o que o robô criou”."}
              </p>
            </div>
          )}
          <AIPanel runId={open?.id} findings={rep.aiFindings} cases={rep.aiCases} />
          {rep.crud && rep.crud.length > 0 && (
            <div className="mb-4 text-xs bg-slate-900 border border-slate-800 rounded-lg p-3">
              <div className="font-medium mb-2">🔁 CRUD das telas (itens criados pelo robô, com a tag)</div>
              <table className="w-full text-left">
                <thead className="text-slate-400">
                  <tr><th className="py-1 pr-3">Tela</th><th className="pr-3">Criar / Ler</th><th className="pr-3">Editar</th><th>Excluir</th></tr>
                </thead>
                <tbody>
                  {rep.crud.map((c) => {
                    const mark = (v: string) => (v === "ok" ? <span className="text-emerald-400">✔ ok</span> : v === "falhou" ? <span className="text-red-400">✖ falhou (bug aberto)</span> : <span className="text-slate-500">— não testado</span>);
                    let path = c.url;
                    try { path = new URL(c.url).pathname; } catch { /* mantém */ }
                    return (
                      <tr key={c.url} className="border-t border-slate-800">
                        <td className="py-1 pr-3">{path}</td>
                        <td className="pr-3"><span className="text-emerald-400">✔ {c.read} item(ns)</span></td>
                        <td className="pr-3">{mark(c.update)}</td>
                        <td>{mark(c.remove)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-slate-500">Criar/Ler: o item que o robô criou aparece na lista. Editar e Excluir só rodam se as caixas “Editar” e “Apagar” estiverem marcadas.</p>
            </div>
          )}
          {rep.permissions && rep.permissions.rows.length > 0 && (
            <div className="mb-4 text-xs bg-slate-900 border border-slate-800 rounded-lg p-3">
              <div className="font-medium mb-2">🔐 Permissões por perfil (conferido contra o que você declarou)</div>
              {rep.permissions.findings.length === 0 ? (
                <p className="text-emerald-400 mb-2">✔ Tudo conforme a matriz declarada.</p>
              ) : (
                <ul className="mb-3 space-y-1">
                  {rep.permissions.findings.map((f, i) => (
                    <li key={i} className={f.severity === "alto" ? "text-red-300" : "text-amber-300"}>● {f.message}</li>
                  ))}
                </ul>
              )}
              <table className="w-full text-left">
                <thead className="text-slate-400">
                  <tr><th className="py-1 pr-3">Perfil</th><th className="pr-3">Tela</th><th className="pr-3">Abre?</th><th className="pr-3">Criar</th><th className="pr-3">Editar</th><th>Excluir</th></tr>
                </thead>
                <tbody>
                  {rep.permissions.rows.map((r, i) => (
                    <tr key={i} className="border-t border-slate-800">
                      <td className="py-1 pr-3">{r.profile}</td>
                      <td className="pr-3 font-mono">{r.path}</td>
                      <td className="pr-3">{r.state === "aberta" ? <span className="text-emerald-400">abre</span> : <span className="text-slate-400">{r.state}</span>}</td>
                      <td className="pr-3">{r.state === "aberta" ? (r.create ? "vê botão" : "—") : ""}</td>
                      <td className="pr-3">{r.state === "aberta" ? (r.edit ? "vê botão" : "—") : ""}</td>
                      <td>{r.state === "aberta" ? (r.remove ? "vê botão" : "—") : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-slate-500">Só conferência visual: o robô não clicou em criar, editar nem excluir.</p>
            </div>
          )}
          {rep.impact && rep.impact.length > 0 && (
            <div className="mb-4 text-xs text-amber-100 bg-amber-950/30 border border-amber-800/50 rounded-lg p-3 space-y-2">
              <div className="font-medium">🔗 Impacto entre módulos — confira estes módulos, mesmo sem mudança neles:</div>
              {rep.impact.map((i) => (
                <div key={i.changed}>
                  <div>
                    <b>{i.changed}</b> teve alterações ({i.why.slice(0, 3).join("; ")}) e pode ter afetado:
                  </div>
                  <ul className="ml-4 list-disc text-amber-200/90">
                    {i.mayAffect.map((a) => (
                      <li key={a.module}>
                        <b>{a.module}</b>
                        {a.outOfScope && <span className="text-red-300"> (está fora do reteste — marque em “Módulos para retestar”)</span>} — {a.because.join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {rep.map && (
            <details className="mb-4 text-xs text-slate-400 bg-slate-900 border border-slate-800 rounded-lg p-3">
              <summary className="cursor-pointer">🗺 Mapa do sistema guardado ({rep.map.pages.length} tela(s), {rep.map.menu.length} navegação(ões))</summary>
              <div className="mt-2 space-y-0.5">
                {rep.map.pages.map((p) => (
                  <div key={p.path}>{p.path} <span className="text-slate-500">· {p.title || "sem título"}{p.fields.length ? ` · campos: ${p.fields.join(", ")}` : ""}</span></div>
                ))}
              </div>
            </details>
          )}
          {(rep.learned > 0 || (rep.learnedFromCases || 0) > 0) && (
            <div className="mb-4 text-xs text-sky-300 bg-sky-950/30 border border-sky-800/50 rounded-lg p-3">
              🧠 O agente viu {rep.learned} campo(s) nos formulários e aprendeu {rep.learnedFromCases || 0} com os seus casos de teste. <Link to="/test-data" className="underline">Revise as sugestões em Massa de dados</Link> para os próximos testes usarem seus valores.
            </div>
          )}

          <details className="mb-4 text-xs bg-slate-900 border border-slate-800 rounded-xl p-3 text-slate-300">
            <summary className="cursor-pointer text-slate-200">Como ler este relatório</summary>
            <ul className="mt-2 space-y-1 list-disc ml-5">
              <li><b>Passaram / falharam:</b> cada teste faz os passos do caso e confere o resultado. “Falharam” são só os que de fato falharam; os que não terminaram no tempo limite aparecem à parte.</li>
              <li><b>Regressão:</b> o teste passava na rodada anterior (do mesmo perfil) e agora falha. <b>Corrigido:</b> falhava e agora passa. <b>Novo:</b> primeira vez que roda.</li>
              <li><b>Ambiente / teste desatualizado / sistema:</b> o robô tenta separar o que é problema da rede ou do login, o que é teste que precisa ser refeito e o que parece bug do sistema. Só o último abre bug.</li>
              <li><b>Bug ligado:</b> quando um teste falha de verdade, o bug aberto fica ligado ao caso. Dê um clique para ir de um ao outro; repetir a rodada não duplica o bug.</li>
              <li><b>Verificação fraca:</b> o caso manual rodou os passos, mas o resultado esperado estava em texto livre; passar só prova que não houve erro de tela nem de API.</li>
              <li><b>Só conferir:</b> nada foi gravado no sistema. <b>Achados da IA:</b> sugestões com certeza; só viram bug se você aprovar.</li>
            </ul>
          </details>

          <h2 className="text-sm font-medium text-slate-300 mb-2">
            {failedTests.length ? `O que precisa de atenção (${failedTests.length})` : "🎉 Tudo passou nesta rodada"}
          </h2>
          <div className="space-y-2 mb-6">
            {failedTests.map((t) => (
              <div key={t.testCaseId} className="bg-slate-900 border border-red-900/40 rounded-xl p-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-slate-100">{t.title}</span>
                  {CHANGE[t.change] && <span className={`text-[10px] px-2 py-0.5 rounded-full ${CHANGE[t.change]!.cls}`}>{CHANGE[t.change]!.label}</span>}
                </div>
                {t.category && t.category !== "sistema" && <div className="mt-1 text-xs text-amber-300">{t.category === "ambiente" ? "⚠ Provável problema de ambiente (não é bug do sistema)" : "⚠ Provável teste desatualizado (a tela pode ter mudado)"}</div>}
                {t.where?.text && <div className="mt-2 text-xs text-amber-200"><b>📍 Onde aconteceu:</b> {t.where.text}</div>}
                <div className="mt-2 text-xs text-slate-300"><b className="text-slate-200">O que isso quer dizer:</b> {explainFailure(t)}</div>
                {t.error && <pre className="mt-2 text-xs text-red-300/90 whitespace-pre-wrap break-words max-h-32 overflow-auto">{t.error}</pre>}
                {t.bugId && (
                  <div className="mt-2 text-xs">
                    🐞 <b className="text-slate-200">Bug ligado:</b>{" "}
                    <Link className="text-indigo-300 underline" to={`/bugs?bug=${t.bugId}`}>{(t.bugTitle || "ver bug").slice(0, 90)}</Link>
                    <span className="text-slate-500"> · {t.bugStatus === "OPEN" ? "aberto" : t.bugStatus === "IN_PROGRESS" ? "em andamento" : t.bugStatus === "IN_REVIEW" ? "em revisão" : t.bugStatus === "REOPENED" ? "reaberto" : t.bugStatus}</span>
                  </div>
                )}
                <div className="mt-2 flex gap-3 text-xs">
                  {t.evidenceUrl && <ShotLink url={t.evidenceUrl} />}
                  {t.videoUrl && <a className="text-indigo-400 underline" href={`${API_URL}${t.videoUrl}`} target="_blank" rel="noreferrer">ver vídeo</a>}
                  <Link className="text-indigo-300 underline" to={`/test-cases?case=${t.testCaseId}`}>abrir o caso de teste</Link>
                  <Link className="text-slate-400 underline" to={t.bugId ? `/bugs?bug=${t.bugId}` : "/bugs"}>bugs</Link>
                </div>
              </div>
            ))}
          </div>

          <button onClick={() => setShowAll((v) => !v)} className="text-xs text-slate-400 hover:text-slate-200 mb-2">
            {showAll ? "▾ Esconder" : "▸ Ver"} todos os testes e páginas
          </button>
          {showAll && (
            <div className="grid md:grid-cols-2 gap-4 mb-6">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-slate-400">Testes</span>
                  {([["all", "todos"], ["passed", "passaram"], ["failed", "não passaram"]] as const).map(([k, l]) => (
                    <button key={k} onClick={() => setTestFilter(k)} className={`px-2 py-0.5 rounded-full ${testFilter === k ? "bg-indigo-500/20 text-indigo-200" : "text-slate-500 hover:text-slate-300"}`}>{l}</button>
                  ))}
                </div>
                <div className="text-[10px] text-slate-500 mb-2">Cada teste guarda a captura da tela final (e o vídeo, se ligado), inclusive os que passaram: use como prova de que o fluxo funciona.</div>
                {rep.tests.filter((t) => (testFilter === "all" ? true : testFilter === "passed" ? t.status === "PASSED" : t.status !== "PASSED")).map((t) => (
                  <div key={t.testCaseId} className="flex items-center gap-2 py-0.5">
                    <span>{t.status === "PASSED" ? "✅" : t.status === "FAILED" ? "❌" : "⏳"}</span>
                    <span className="text-slate-300 truncate" title={t.title}>{t.title}</span>
                    {CHANGE[t.change] && <span className={`text-[10px] px-1.5 rounded-full ${CHANGE[t.change]!.cls}`}>{CHANGE[t.change]!.label}</span>}
                    <span className="ml-auto flex gap-2 shrink-0">
                      {t.evidenceUrl && <ShotLink url={t.evidenceUrl} label="print" />}
                      {t.videoUrl && <a className="text-indigo-400 underline" href={`${API_URL}${t.videoUrl}`} target="_blank" rel="noreferrer">vídeo</a>}
                    </span>
                  </div>
                ))}
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs">
                <div className="text-slate-400 mb-2">Páginas exploradas</div>
                {rep.pages.map((p) => (
                  <div key={p.url} className="py-0.5 text-slate-300 truncate" title={p.url}>
                    {p.title || p.url} <span className="text-slate-500">· {p.forms} form · {p.consoleErrors + p.httpErrors} erro(s){p.clicks ? ` · ${p.clicks} clique(s)` : ""}</span>
                    {!!p.apiErrors?.length && (
                      <div className="text-rose-300 pl-3 whitespace-normal">
                        {p.apiErrors.slice(0, 5).map((e, i) => (
                          <div key={i}>API {e.status} · {e.method} {e.url.replace(/^https?:\/\/[^/]+/, "")}{e.trigger ? ` (ao clicar em "${e.trigger}")` : ""}</div>
                        ))}
                      </div>
                    )}
                    {p.screenshotUrl && (
                      <span className="ml-2"><ShotLink url={p.screenshotUrl} label="print" /></span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {projectId && open?.status === "COMPLETED" && (
        <div className="mb-6">
          <div className="text-sm text-slate-300 font-medium mb-2">Depois da rodada: revisar e enviar</div>
          <div className="text-xs text-slate-500 mb-3">Os bugs desta rodada ficam só aqui até você enviar. Escolha a rodada, o tipo (automático, inicial ou reteste) e clique em "Enviar ao QA Manager". O envio é sempre manual.</div>
          <QaManagerCard projectId={projectId} tag={autoTag || "QA-AUTO"} />
        </div>
      )}

      {exportOpen && projectId && <ExportDialog projectId={projectId} onClose={() => setExportOpen(false)} />}

      {runs.length > 0 && <RunHistory runs={runs} openId={open?.id} onOpen={openRun}
        onDelete={async (id) => { try { await api.delete(`/autopilot/runs/${id}`); if (open?.id === id) setOpen(null as any); await loadRuns(); } catch { /* segue */ } }}
        onCleanup={async (keep) => { try { await api.post("/autopilot/runs/cleanup", { projectId, keepLast: keep }); await loadRuns(); } catch { /* segue */ } }} />}
    </div>
  );
}
