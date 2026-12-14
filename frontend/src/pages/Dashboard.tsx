import { useEffect, useState } from "react";
import { api } from "../api/client";

interface Project { id: string; name: string; }
interface Metrics {
  totalTestCases: number;
  totalBugs: number;
  returnedBugs?: number;
  automationCoverage: number;
  bugsBySeverity: { severity: string; _count: number }[];
  bugsByStatus: { status: string; _count: number }[];
  executionsSummary: { total: number; passed: number; failed: number; passRate: number };
}

function Card({ label, value, accent }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
      <div className="text-xs text-slate-500 mb-2">{label}</div>
      <div className={`text-2xl font-semibold ${accent || "text-slate-100"}`}>{value}</div>
    </div>
  );
}

export default function Dashboard() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string>("all");
  const [metrics, setMetrics] = useState<Metrics | null>(null);

  useEffect(() => {
    api.get("/projects").then((res) => setProjects(res.data));
  }, []);

  useEffect(() => {
    setMetrics(null);
    const query = projectId === "all" ? "" : `?projectId=${projectId}`;
    api.get(`/dashboard/metrics${query}`).then((res) => setMetrics(res.data));
  }, [projectId]);

  return (
    <div>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Dashboard Executivo</h1>
          <p className="text-sm text-slate-500 mt-1">Visão geral de cobertura, execuções e bugs do projeto.</p>
        </div>
        <select
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="all">Todos os projetos</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      {!metrics ? (
        <div className="text-slate-500 text-sm">Carregando métricas...</div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
            <Card label="Casos de Teste" value={metrics.totalTestCases} />
            <Card label="Bugs" value={metrics.totalBugs} accent="text-red-400" />
            <Card label="Bugs que voltaram" value={metrics.returnedBugs ?? 0} accent="text-amber-400" />
            <Card label="Cobertura de Automação" value={`${metrics.automationCoverage}%`} accent="text-indigo-400" />
            <Card label="Taxa de Sucesso" value={`${metrics.executionsSummary.passRate}%`} accent="text-emerald-400" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <div className="text-sm text-slate-300 mb-3">Bugs por Severidade</div>
              {metrics.bugsBySeverity.length === 0 && (
                <div className="text-xs text-slate-600">Nenhum bug registrado ainda</div>
              )}
              {metrics.bugsBySeverity.map((b) => (
                <div key={b.severity} className="flex justify-between text-sm py-1 border-b border-slate-800 last:border-0">
                  <span className="text-slate-400">{b.severity}</span>
                  <span className="text-slate-200">{b._count}</span>
                </div>
              ))}
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <div className="text-sm text-slate-300 mb-3">Execuções (últimas 200)</div>
              <div className="flex justify-between text-sm py-1">
                <span className="text-slate-400">Total</span>
                <span className="text-slate-200">{metrics.executionsSummary.total}</span>
              </div>
              <div className="flex justify-between text-sm py-1">
                <span className="text-slate-400">Passou</span>
                <span className="text-emerald-400">{metrics.executionsSummary.passed}</span>
              </div>
              <div className="flex justify-between text-sm py-1">
                <span className="text-slate-400">Falhou</span>
                <span className="text-red-400">{metrics.executionsSummary.failed}</span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
