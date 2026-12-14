import { useEffect, useState, FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import ClickupBar, { inClickup } from "../components/ClickupBar";
import NetworkViewer from "../components/NetworkViewer";

interface Project { id: string; name: string; }
interface Bug {
  id: string;
  reopenCount?: number;
  title: string;
  description: string;
  priority: string;
  severity: string;
  status: string;
  environment?: string | null;
  stepsToReproduce?: string | null;
  evidenceUrls?: string[];
  externalIssueUrl?: string | null;
  probableCause?: string | null;
  suggestedFix?: string | null;
  executionId?: string | null;
  createdAt: string;
  testCase?: { id?: string; title: string; steps: { action: string; expected: string }[]; module?: string | null } | null;
  investigationData?: { origem?: { trigger?: string; runId?: string; at?: string } | null; videoUrl?: string; measure?: { decoded?: unknown[]; calls?: unknown[] } | null } | null;
}

const severityColor: Record<string, string> = {
  MINOR: "bg-slate-800 text-slate-400",
  MAJOR: "bg-amber-500/15 text-amber-400",
  CRITICAL: "bg-orange-500/15 text-orange-400",
  BLOCKER: "bg-red-500/15 text-red-400",
};

const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3333";
const PAGE_SIZE = 20;
const NO_MODULE_KEY = "__sem_modulo__";

export default function Bugs() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [params] = useSearchParams();
  const highlight = params.get("bug");
  const [bugs, setBugs] = useState<Bug[]>([]);
  const [total, setTotal] = useState(0);
  // vindo do relatório ou do caso de teste: rola até o bug e destaca
  useEffect(() => { if (highlight) setTimeout(() => document.getElementById(`bug-${highlight}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 400); }, [highlight, bugs.length]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSel = (id: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const [modules, setModules] = useState<string[]>([]);
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [onlyReturned, setOnlyReturned] = useState(false);
  const [originFilter, setOriginFilter] = useState<"ALL" | "AUTO" | "MANUAL">("ALL");

  const [showForm, setShowForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stepsToReproduce, setStepsToReproduce] = useState("");
  const [environment, setEnvironment] = useState("");
  const [severity, setSeverity] = useState("MAJOR");
  const [priority, setPriority] = useState("MEDIUM");
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [expandedEvidence, setExpandedEvidence] = useState<string | null>(null);
  // nota de investigação (rascunho com o que o robô mediu na tela); serve para qualquer sistema de chamados
  const [note, setNote] = useState<{ title: string; text: string; hasDecoded: boolean } | null>(null);
  const [noteBusy, setNoteBusy] = useState<string | null>(null);
  const [noteCopied, setNoteCopied] = useState(false);
  const [netFor, setNetFor] = useState<{ id: string; title: string } | null>(null);
  async function openNote(b: Bug) {
    setNoteBusy(b.id);
    try {
      const { data } = await api.get(`/bugs/${b.id}/investigation-note`);
      setNote({ title: b.title, text: data.markdown, hasDecoded: !!data.hasDecoded });
      setNoteCopied(false);
    } catch {
      alert("Não consegui montar a nota agora. Tente de novo.");
    } finally {
      setNoteBusy(null);
    }
  }
  function downloadNote() {
    if (!note) return;
    const blob = new Blob([note.text], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nota-de-investigacao.md";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  useEffect(() => {
    api.get("/projects").then((res) => {
      setProjects(res.data);
      if (res.data[0]) setProjectId(res.data[0].id);
    });
  }, []);

  async function load(offset: number) {
    if (!projectId) return;
    const params: Record<string, string | number> = { projectId, limit: PAGE_SIZE, offset };
    if (statusFilter !== "ALL") params.status = statusFilter;
    if (onlyReturned) params.returned = "1";
    if (moduleFilter !== "ALL") params.module = moduleFilter === NO_MODULE_KEY ? "__none__" : moduleFilter;

    const { data } = await api.get("/bugs", { params });
    setTotal(data.total);
    if (offset === 0) setBugs(data.bugs);
    else setBugs((prev) => [...prev, ...data.bugs]);
  }

  useEffect(() => {
    if (!projectId) return;
    load(0);
    api.get(`/test-cases/modules?projectId=${projectId}`).then((res) => setModules(res.data));
  }, [projectId, statusFilter, moduleFilter, onlyReturned]);

  async function handleLoadMore() {
    setLoadingMore(true);
    await load(bugs.length);
    setLoadingMore(false);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      await api.post("/bugs", {
        projectId, title, description, stepsToReproduce, environment,
        severity, priority,
      });
      setTitle("");
      setDescription("");
      setStepsToReproduce("");
      setEnvironment("");
      setShowForm(false);
      load(0);
    } catch (err: any) {
      setCreateError(err?.response?.data?.error || "Erro ao criar bug. Confira sua conexão e tenta de novo.");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Excluir este bug? Essa ação não pode ser desfeita.")) return;
    try {
      await api.delete(`/bugs/${id}`);
      setBugs((prev) => prev.filter((b) => b.id !== id));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao excluir o bug. Tenta de novo.");
    }
  }

  async function downloadReport(format: "pdf" | "docx" | "csv") {
    if (!projectId) return;
    setExportingFormat(format);
    try {
      const response = await api.get("/bugs/export", {
        params: { projectId, format },
        responseType: "blob",
      });
      const url = URL.createObjectURL(response.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `relatorio-bugs.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // silencioso — se quiser, dá pra exibir um toast de erro aqui
    } finally {
      setExportingFormat(null);
    }
  }

  // Agrupa os bugs já carregados pelo módulo do caso de teste que os
  // originou — mesma organização que você já usa em Casos de Teste.
  const groups: { key: string; label: string; items: Bug[] }[] = [];
  const autoOrigin = (b: Bug) => b.investigationData?.origem?.runId ? b.investigationData.origem : null;
  const originLabel = (t?: string) => (t === "webhook" ? "link de CI/deploy" : "horário");
  const shown = bugs.filter((b) => originFilter === "ALL" || (originFilter === "AUTO" ? !!autoOrigin(b) : !autoOrigin(b)));
  for (const b of shown) {
    const key = b.testCase?.module || NO_MODULE_KEY;
    const label = b.testCase?.module || "Sem módulo (manual ou exploração automática)";
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = { key, label, items: [] };
      groups.push(group);
    }
    group.items.push(b);
  }

  return (
    <div>
      <div className="flex justify-between items-start mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Bugs</h1>
          <p className="text-sm text-slate-500 mt-1">Rastreados automaticamente por falha de teste, ou criados manualmente.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => downloadReport("pdf")}
            disabled={exportingFormat !== null || !projectId}
            className="text-xs bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-red-300 px-3 py-2 rounded-lg"
          >
            {exportingFormat === "pdf" ? "Gerando..." : "⬇ Relatório PDF"}
          </button>
          <button
            onClick={() => downloadReport("docx")}
            disabled={exportingFormat !== null || !projectId}
            className="text-xs bg-blue-500/15 hover:bg-blue-500/25 disabled:opacity-50 text-blue-300 px-3 py-2 rounded-lg"
          >
            {exportingFormat === "docx" ? "Gerando..." : "⬇ Relatório DOCX"}
          </button>
          <button
            onClick={() => downloadReport("csv")}
            disabled={exportingFormat !== null || !projectId}
            className="text-xs bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 px-3 py-2 rounded-lg"
          >
            {exportingFormat === "csv" ? "Gerando..." : "⬇ CSV"}
          </button>
          <button
            onClick={() => setShowForm((s) => !s)}
            className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            {showForm ? "Cancelar" : "Novo Bug"}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-6 flex-wrap">
        <select
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
        >
          <option value="ALL">Todos os módulos</option>
          {modules.map((m) => <option key={m} value={m}>{m}</option>)}
          <option value={NO_MODULE_KEY}>Sem módulo</option>
        </select>
        <select
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">Todos os status</option>
          <option value="OPEN">Aberto</option>
          <option value="IN_PROGRESS">Em progresso</option>
          <option value="RESOLVED">Resolvido</option>
          <option value="CLOSED">Fechado</option>
        </select>
        <select
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
          value={originFilter}
          onChange={(e) => setOriginFilter(e.target.value as any)}
        >
          <option value="ALL">Toda origem</option>
          <option value="AUTO">Só de rodada automática (CI/horário)</option>
          <option value="MANUAL">Só de rodada manual</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer" title="Bugs que já foram corrigidos (Em revisão ou Fechados) e voltaram">
          <input type="checkbox" checked={onlyReturned} onChange={(e) => setOnlyReturned(e.target.checked)} />
          ↩ Só os que voltaram
        </label>
        <div className="text-xs text-slate-500">
          {bugs.length} de {total} bug(s)
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6">
          <input
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Título do bug"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <textarea
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Descrição do problema"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
          <textarea
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Passos para reproduzir (opcional, mas ajuda muito o relatório)"
            value={stepsToReproduce}
            onChange={(e) => setStepsToReproduce(e.target.value)}
          />
          <input
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Ambiente / URL onde ocorreu (opcional)"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
          />
          <div className="flex gap-3 mb-3">
            <select
              className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {["MINOR", "MAJOR", "CRITICAL", "BLOCKER"].map((s) => <option key={s}>{s}</option>)}
            </select>
            <select
              className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          {createError && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-3">
              ❌ {createError}
            </div>
          )}
          <button
            disabled={creating}
            className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            {creating ? "Registrando..." : "Registrar Bug"}
          </button>
        </form>
      )}

      {projectId && <ClickupBar projectId={projectId} bugs={bugs} selected={selected} setSelected={setSelected} onSent={(r) => setBugs((prev) => prev.map((b) => { const hit = r.sent.find((x) => x.bugId === b.id); return hit ? { ...b, externalIssueUrl: hit.url } : b; }))} />}
      <div className="space-y-8">
        {groups.map((group) => (
          <div key={group.key}>
            <div className="text-sm font-medium text-slate-300 mb-3 flex items-center gap-2">
              🏷️ {group.label}
              <span className="text-xs text-slate-600 font-normal">({group.items.length})</span>
            </div>
            <div className="space-y-3">
              {group.items.map((b) => (
                <div key={b.id} id={`bug-${b.id}`} className={`bg-slate-900 border rounded-2xl p-5 ${highlight === b.id ? "border-indigo-500" : "border-slate-800"}`}>
                  <div className="flex justify-between items-start mb-1 gap-3">
                    <div className="flex items-start gap-2">
                      {!inClickup(b) && <input type="checkbox" className="mt-1" title="Marcar para enviar ao ClickUp" checked={selected.has(b.id)} onChange={() => toggleSel(b.id)} />}
                      <div className="text-slate-100 font-medium whitespace-pre-line">{b.title}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {(b.reopenCount || 0) > 0 && (
                        <span className="text-xs px-2 py-1 rounded-full bg-amber-500/15 text-amber-200" title="Já foi corrigido/fechado e voltou a falhar">
                          ↩ Voltou{(b.reopenCount || 0) > 1 ? ` ×${b.reopenCount}` : ""}
                        </span>
                      )}
                      {autoOrigin(b) && (
                        <span
                          className="text-xs px-2 py-1 rounded-full bg-sky-500/15 text-sky-200"
                          title={`Aberto por rodada automática (${originLabel(autoOrigin(b)?.trigger)}) em ${autoOrigin(b)?.at ? new Date(autoOrigin(b)!.at!).toLocaleString("pt-BR") : ""}`}
                        >
                          🔁 {autoOrigin(b)?.trigger === "webhook" ? "CI/deploy" : "agendada"}
                        </span>
                      )}
                      <span className={`text-xs px-2 py-1 rounded-full ${severityColor[b.severity]}`}>{b.severity}</span>
                      {b.executionId && (
                        <button
                          onClick={() => setNetFor({ id: b.executionId as string, title: b.title })}
                          title="Ver a rede (chamadas e respostas) e o console desta execução, como no DevTools"
                          className="text-xs px-2 py-1 rounded-full bg-slate-800 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-300"
                        >
                          🌐 Network
                        </button>
                      )}
                      {!!b.investigationData?.measure?.calls?.length && (
                        <button
                          onClick={() => openNote(b)}
                          disabled={noteBusy === b.id}
                          title="Rascunho da nota de investigação com o que o robô mediu na tela"
                          className="text-xs px-2 py-1 rounded-full bg-slate-800 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-300 disabled:opacity-50"
                        >
                          {noteBusy === b.id ? "…" : "📝 Nota de investigação"}
                        </button>
                      )}
                      <button
                        onClick={() => handleDelete(b.id)}
                        title="Excluir bug"
                        className="text-xs px-2 py-1 rounded-full bg-slate-800 hover:bg-red-500/20 text-slate-500 hover:text-red-400"
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 mb-2">
                    📅 {new Date(b.createdAt).toLocaleDateString("pt-BR")} às {new Date(b.createdAt).toLocaleTimeString("pt-BR")}
                  </div>
                  <div className="text-xs text-slate-500 mb-2 whitespace-pre-line">{b.description}</div>
                  <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 items-center">
                    <span>Status: {b.status} · Prioridade: {b.priority}</span>
                    {b.environment && (
                      b.environment.startsWith("http") ? (
                        <a
                          href={b.environment}
                          target="_blank"
                          rel="noreferrer"
                          className="text-indigo-400 hover:underline"
                          title="Abrir a página onde o bug foi encontrado"
                        >
                          🌐 {b.environment}
                        </a>
                      ) : (
                        <span>🌐 {b.environment}</span>
                      )
                    )}
                    {(!!b.evidenceUrls?.length || b.investigationData?.videoUrl) && (
                      <button
                        onClick={() => setExpandedEvidence(expandedEvidence === b.id ? null : b.id)}
                        className="text-indigo-400 hover:underline"
                      >
                        📎 {(b.evidenceUrls?.length || 0) + (b.investigationData?.videoUrl ? 1 : 0)} evidência(s)
                        {expandedEvidence === b.id ? " ▾" : " ▸"}
                      </button>
                    )}
                    {b.externalIssueUrl && (
                      <a href={b.externalIssueUrl} target="_blank" rel="noreferrer" className="text-indigo-400 hover:underline">
                        🔗 {inClickup(b) ? "Task no ClickUp" : "Issue externa"}
                      </a>
                    )}
                  </div>

                  {expandedEvidence === b.id && (!!b.evidenceUrls?.length || b.investigationData?.videoUrl) && (
                    <div className="flex flex-wrap gap-3 mt-3 pt-3 border-t border-slate-800">
                      {b.evidenceUrls?.map((url, i) => (
                        <a key={i} href={`${API_URL}${url}`} target="_blank" rel="noreferrer" title="Abrir em tamanho real">
                          <img
                            src={`${API_URL}${url}`}
                            alt={`Evidência ${i + 1}`}
                            className="h-32 rounded-lg border border-slate-700 hover:border-indigo-500 transition-colors"
                          />
                        </a>
                      ))}
                      {b.investigationData?.videoUrl && (
                        <div>
                          <div className="text-xs text-slate-500 mb-1">🎥 Vídeo da execução</div>
                          <video
                            src={`${API_URL}${b.investigationData.videoUrl}`}
                            controls
                            className="rounded-lg border border-slate-700 max-h-32"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {(b.testCase || b.stepsToReproduce) && (
                    <div className="mt-3 pt-3 border-t border-slate-800 text-xs space-y-2">
                      {b.testCase?.id && (
                        <Link to={`/test-cases?case=${b.testCase.id}`} className="inline-block text-indigo-300 hover:underline">📋 Abrir o caso de teste deste bug →</Link>
                      )}
                      {b.testCase && (
                        <div>
                          <div className="text-slate-500 mb-1">
                            📋 Passos do caso de teste que encontrou o bug: <span className="text-slate-400 whitespace-pre-line">{b.testCase.title}</span>
                          </div>
                          <ol className="text-slate-400 list-decimal list-inside space-y-0.5">
                            {b.testCase.steps?.map((s, i) => (
                              <li key={i} className="whitespace-pre-line">{s.action} → {s.expected}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                      {b.stepsToReproduce && (
                        <div>
                          <div className="text-slate-500 mb-1">🧭 Passos para reproduzir</div>
                          <div className="text-slate-400 whitespace-pre-line">{b.stepsToReproduce}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {(b.probableCause || b.suggestedFix) && (
                    <div className="mt-3 pt-3 border-t border-slate-800 text-xs space-y-2">
                      <div className="text-indigo-300 font-medium">🔎 Análise do Agente Investigador</div>
                      {b.probableCause && (
                        <div className="text-slate-400 whitespace-pre-line">
                          <span className="text-slate-500">Causa provável e onde investigar: </span>{b.probableCause}
                        </div>
                      )}
                      {b.suggestedFix && (
                        <div className="text-slate-400 whitespace-pre-line">
                          <span className="text-slate-500">Correção sugerida: </span>{b.suggestedFix}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        {bugs.length === 0 && <div className="text-sm text-slate-600">Nenhum bug encontrado com esses filtros.</div>}
      </div>

      {bugs.length < total && (
        <button
          onClick={handleLoadMore}
          disabled={loadingMore}
          className="w-full mt-6 text-sm bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 py-2.5 rounded-lg"
        >
          {loadingMore ? "Carregando..." : `Carregar mais (${total - bugs.length} restante(s))`}
        </button>
      )}

      {netFor && <NetworkViewer executionId={netFor.id} title={netFor.title} onClose={() => setNetFor(null)} />}

      {note && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setNote(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-slate-800">
              <div className="text-slate-100 font-medium">📝 Nota de investigação</div>
              <div className="text-xs text-slate-500 mt-1 whitespace-pre-line">{note.title}</div>
              <div className="text-xs text-slate-500 mt-1">
                Rascunho: revise e complete o que está entre {"<>"}. Serve para qualquer sistema de chamados, e-mail ou conversa.
                {!note.hasDecoded && " O robô não achou parâmetros em base64 nesta execução; as chamadas vistas estão no item 3."}
              </div>
            </div>
            <textarea readOnly value={note.text} className="flex-1 m-4 p-3 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 font-mono min-h-[300px]" />
            <div className="p-4 pt-0 flex gap-2 justify-end">
              <button
                onClick={async () => { try { await navigator.clipboard.writeText(note.text); setNoteCopied(true); } catch { alert("Não consegui copiar. Selecione o texto e use Ctrl+C."); } }}
                className="text-sm px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                {noteCopied ? "Copiado ✓" : "Copiar"}
              </button>
              <button onClick={downloadNote} className="text-sm px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200">Baixar .md</button>
              <button onClick={() => setNote(null)} className="text-sm px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400">Fechar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
