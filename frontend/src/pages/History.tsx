import NetworkViewer from "../components/NetworkViewer";
import { useEffect, useState } from "react";
import { api } from "../api/client";

interface Project { id: string; name: string; }

interface RawExecution {
  id: string;
  status: "PENDING" | "PASSED" | "FAILED" | "BLOCKED" | "SKIPPED";
  durationMs?: number | null;
  evidenceUrl?: string | null;
  videoUrl?: string | null;
  notes?: string | null;
  executedAt: string;
  testCase?: { id: string; title: string };
}
interface RawSession {
  id: string;
  startUrl: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  pagesVisited: number;
  totalErrors: number;
  errorMessage?: string | null;
  authMessage?: string | null;
  createdAt: string;
}

// Unifica os dois agentes (Executor e Exploratório) numa linha do tempo só
// — cada um tem seu próprio status/dados, mas pro histórico o que importa
// é "o que rodou, quando, e deu certo ou não".
interface HistoryItem {
  id: string;
  kind: "execution" | "exploration";
  title: string;
  timestamp: string;
  bucket: "PASSED" | "FAILED" | "PENDING";
  rawStatus: string;
  durationMs?: number | null;
  evidenceUrl?: string | null;
  videoUrl?: string | null;
  notes?: string | null;
  pagesVisited?: number;
  totalErrors?: number;
}

const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3333";

const bucketColor: Record<string, string> = {
  PASSED: "text-emerald-400",
  FAILED: "text-red-400",
  PENDING: "text-amber-400",
};
const bucketIcon: Record<string, string> = {
  PASSED: "✅",
  FAILED: "❌",
  PENDING: "⏸",
};

function formatDuration(ms?: number | null) {
  if (!ms) return "";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export default function History() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [netFor, setNetFor] = useState<{ id: string; title: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [kindFilter, setKindFilter] = useState<string>("ALL");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get("/projects").then((res) => {
      setProjects(res.data);
      if (res.data[0]) setProjectId(res.data[0].id);
    });
  }, []);

  useEffect(() => {
    if (!projectId) return;
    setLoadError(null);
    setLoading(true);
    Promise.all([
      api.get(`/executions?projectId=${projectId}&limit=200`),
      api.get(`/explore?projectId=${projectId}`),
    ])
      .then(([execRes, exploreRes]) => {
      const executions: HistoryItem[] = (execRes.data as RawExecution[]).map((e) => ({
        id: e.id,
        kind: "execution",
        title: e.testCase?.title || "(caso de teste removido)",
        timestamp: e.executedAt,
        bucket: e.status === "PASSED" ? "PASSED" : e.status === "PENDING" ? "PENDING" : "FAILED",
        rawStatus: e.status,
        durationMs: e.durationMs,
        evidenceUrl: e.evidenceUrl,
        videoUrl: e.videoUrl,
        notes: e.notes,
      }));

      const explorations: HistoryItem[] = (exploreRes.data as RawSession[]).map((s) => ({
        id: s.id,
        kind: "exploration",
        title: `🧭 Exploração: ${s.startUrl}`,
        timestamp: s.createdAt,
        bucket: s.status === "COMPLETED" ? "PASSED" : s.status === "RUNNING" ? "PENDING" : "FAILED",
        rawStatus: s.status,
        notes: s.errorMessage || s.authMessage,
        pagesVisited: s.pagesVisited,
        totalErrors: s.totalErrors,
      }));

      const merged = [...executions, ...explorations].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setItems(merged);
      })
      .catch((err) => {
        setLoadError(err?.response?.data?.error || err?.message || "Erro ao carregar o histórico");
        setItems([]);
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  const filtered = items.filter(
    (i) =>
      (statusFilter === "ALL" || i.bucket === statusFilter) &&
      (kindFilter === "ALL" || i.kind === kindFilter)
  );

  // Agrupa por dia (dd/mm/aaaa) — cada grupo é "a bateria daquele dia",
  // já misturando execução de teste e exploração.
  const groups: { date: string; items: HistoryItem[] }[] = [];
  for (const i of filtered) {
    const date = new Date(i.timestamp).toLocaleDateString("pt-BR");
    let group = groups.find((g) => g.date === date);
    if (!group) {
      group = { date, items: [] };
      groups.push(group);
    }
    group.items.push(i);
  }

  return (
    <div>
      <h1 className="text-xl font-semibold text-slate-100 mb-1">📅 Histórico</h1>
      <p className="text-sm text-slate-500 mb-6">
        Bateria de testes e explorações rodadas em cada dia — Agente Executor e Agente
        Exploratório juntos na mesma linha do tempo.
      </p>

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
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
        >
          <option value="ALL">Execuções + Explorações</option>
          <option value="execution">Só execuções de teste</option>
          <option value="exploration">Só explorações</option>
        </select>
        <select
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">Todos os status</option>
          <option value="PASSED">Passou / Concluído</option>
          <option value="FAILED">Falhou</option>
          <option value="PENDING">Em andamento</option>
        </select>
      </div>

      {loading && <div className="text-sm text-slate-600">Carregando...</div>}

      {loadError && (
        <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-4">
          ❌ {loadError}
        </div>
      )}

      {!loading && !loadError && groups.length === 0 && (
        <div className="text-sm text-slate-600">Nenhuma execução ou exploração registrada ainda pra esse projeto.</div>
      )}

      <div className="space-y-6">
        {groups.map((group) => {
          const passed = group.items.filter((i) => i.bucket === "PASSED").length;
          const failed = group.items.filter((i) => i.bucket === "FAILED").length;
          return (
            <div key={group.date}>
              <div className="flex items-center gap-3 mb-2">
                <div className="text-sm font-medium text-slate-300">{group.date}</div>
                <div className="text-xs text-slate-500">
                  {group.items.length} item(ns) · ✅ {passed} · ❌ {failed}
                </div>
              </div>
              <div className="space-y-2">
                {group.items.map((i) => (
                  <div key={`${i.kind}-${i.id}`} className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                    <button
                      onClick={() => setExpandedId(expandedId === i.id ? null : i.id)}
                      className="w-full flex items-center justify-between text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`text-xs font-medium ${bucketColor[i.bucket]}`}>
                          {bucketIcon[i.bucket]} {i.rawStatus}
                        </span>
                        <span className="text-sm text-slate-300 truncate">{i.title}</span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 shrink-0">
                        <span>{new Date(i.timestamp).toLocaleTimeString("pt-BR")}</span>
                        {i.durationMs != null && <span>{formatDuration(i.durationMs)}</span>}
                        {i.kind === "exploration" && <span>{i.pagesVisited} página(s)</span>}
                        <span>{expandedId === i.id ? "▾" : "▸"}</span>
                      </div>
                    </button>

                    {expandedId === i.id && (
                      <div className="mt-3 pt-3 border-t border-slate-800 text-xs">
                        {i.notes && <div className="text-red-400 mb-2 whitespace-pre-line">{i.notes}</div>}

                        {i.kind === "exploration" && (
                          <div className="text-slate-400 mb-2">
                            {i.pagesVisited} página(s) visitada(s) · {i.totalErrors} erro(s) encontrado(s) —
                            ver detalhe completo na tela "Exploração (IA)"
                          </div>
                        )}

                        {i.kind === "execution" && i.bucket === "FAILED" && (
                          <button
                            onClick={() => setNetFor({ id: i.id, title: i.title })}
                            className="text-xs px-2.5 py-1 rounded-full bg-slate-800 hover:bg-indigo-500/20 text-slate-300 hover:text-indigo-300 mb-2"
                            title="Ver a rede (chamadas e respostas) e o console desta execução, como no DevTools"
                          >
                            🌐 Ver rede e console
                          </button>
                        )}
                        <div className="flex gap-3 flex-wrap">
                          {i.evidenceUrl && (
                            <div>
                              <div className="text-slate-500 mb-1">Screenshot</div>
                              <a href={`${API_URL}${i.evidenceUrl}`} target="_blank" rel="noreferrer">
                                <img
                                  src={`${API_URL}${i.evidenceUrl}`}
                                  alt="Evidência"
                                  className="h-32 rounded-lg border border-slate-700 hover:border-indigo-500"
                                />
                              </a>
                            </div>
                          )}
                          {i.videoUrl && (
                            <div>
                              <div className="text-slate-500 mb-1">🎥 Vídeo</div>
                              <video
                                src={`${API_URL}${i.videoUrl}`}
                                controls
                                className="rounded-lg border border-slate-700 max-h-32"
                              />
                            </div>
                          )}
                          {i.kind === "execution" && !i.evidenceUrl && !i.videoUrl && (
                            <div className="text-slate-600">Sem evidência anexada a essa execução.</div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {netFor && <NetworkViewer executionId={netFor.id} title={netFor.title} onClose={() => setNetFor(null)} />}
    </div>
  );
}
