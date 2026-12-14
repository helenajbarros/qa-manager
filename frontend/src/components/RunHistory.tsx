import { useMemo, useState } from "react";

type R = {
  id: string; status: string; createdAt: string; finishedAt?: string | null; totalTests: number; passed: number; failed: number;
  options?: { profile?: string; explorer?: string; noWrites?: boolean; rerunOnly?: boolean; scopeCrawl?: boolean; editOwn?: boolean; deleteOwn?: boolean } | null;
};

const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function dayLabel(key: string): string {
  const today = dayKey(new Date().toISOString());
  const yest = dayKey(new Date(Date.now() - 86400000).toISOString());
  const d = new Date(key + "T12:00:00");
  const full = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  return key === today ? `Hoje — ${full}` : key === yest ? `Ontem — ${full}` : full;
}
function duration(r: R): string {
  if (!r.finishedAt) return "";
  const s = Math.max(0, Math.round((new Date(r.finishedAt).getTime() - new Date(r.createdAt).getTime()) / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}` : s >= 60 ? `${Math.floor(s / 60)} min` : `${s}s`;
}
const statusText = (s: string) => (s === "COMPLETED" ? "concluída" : s === "FAILED" ? "falhou" : s === "CANCELLED" ? "cancelada" : "rodando");
const statusColor = (s: string) => (s === "COMPLETED" ? "text-emerald-400" : s === "FAILED" ? "text-red-400" : s === "CANCELLED" ? "text-amber-300" : "text-indigo-300");

/** Rodadas agrupadas por dia, com o que cada uma rodou (perfil, quem explorou, se gravou) e filtros por data, perfil e situação. */
export default function RunHistory({ runs, openId, onOpen, onDelete, onCleanup }: { runs: R[]; openId?: string; onOpen: (id: string) => void; onDelete?: (id: string) => void; onCleanup?: (keep: number) => void }) {
  const [date, setDate] = useState("");
  const [profile, setProfile] = useState("");
  const [status, setStatus] = useState("");

  const profiles = useMemo(() => [...new Set(runs.map((r) => r.options?.profile || "").filter(Boolean))], [runs]);
  const filtered = runs.filter((r) => (!date || dayKey(r.createdAt) === date) && (!profile || (profile === "__padrao__" ? !r.options?.profile : r.options?.profile === profile)) && (!status || r.status === status));
  const groups = useMemo(() => {
    const m = new Map<string, R[]>();
    for (const r of filtered) { const k = dayKey(r.createdAt); (m.get(k) || m.set(k, []).get(k)!).push(r); }
    return [...m.entries()];
  }, [filtered]);

  const sel = "bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-100";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <h2 className="text-sm font-medium text-slate-300">Rodadas anteriores</h2>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={sel} title="Ver só um dia" />
        <select value={profile} onChange={(e) => setProfile(e.target.value)} className={sel}>
          <option value="">Todos os perfis</option>
          <option value="__padrao__">Login padrão</option>
          {profiles.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={sel}>
          <option value="">Todas as situações</option>
          <option value="COMPLETED">Concluídas</option>
          <option value="CANCELLED">Canceladas</option>
          <option value="FAILED">Com falha</option>
          <option value="RUNNING">Rodando</option>
        </select>
        {onCleanup && runs.length > 5 && <button className="text-xs text-red-300 hover:underline ml-auto" onClick={() => { const v = window.prompt("Manter quantas rodadas mais recentes? As outras serão apagadas do histórico (não apaga nada do sistema testado nem do QA Manager).", "5"); const n = Number(v); if (v !== null && Number.isFinite(n) && n >= 0) onCleanup(Math.floor(n)); }}>apagar antigas…</button>}
        {(date || profile || status) && <button className="text-xs text-indigo-300 hover:underline" onClick={() => { setDate(""); setProfile(""); setStatus(""); }}>limpar filtros</button>}
      </div>
      {!groups.length && <p className="text-xs text-slate-500">Nenhuma rodada com esses filtros.</p>}
      {groups.map(([key, list]) => (
        <div key={key} className="mb-3">
          <div className="text-xs font-medium text-slate-400 mb-1 capitalize">{dayLabel(key)} <span className="text-slate-600">· {list.length} rodada{list.length > 1 ? "s" : ""}</span></div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800">
            {list.map((r) => {
              const o = r.options || {};
              const chips = [
                o.profile ? `perfil ${o.profile}` : "login padrão",
                o.explorer === "ia" ? "IA" : "Robô",
                o.rerunOnly ? "retestou o salvo" : o.scopeCrawl ? "só módulos marcados" : "exploração completa",
                o.noWrites ? "só conferir" : o.deleteOwn ? "gravou e apagou" : o.editOwn ? "gravou e editou" : "gravou no sistema",
              ];
              return (
                <div key={r.id} className={`flex items-center hover:bg-slate-800/60 ${openId === r.id ? "bg-slate-800/60" : ""}`}>
                <button onClick={() => onOpen(r.id)} className="flex-1 text-left px-4 py-2.5 text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-slate-400 w-12">{new Date(r.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className={`w-20 ${statusColor(r.status)}`}>{statusText(r.status)}</span>
                  {r.status === "COMPLETED" && <span className="text-slate-300">{r.totalTests} testes · ✅ {r.passed} · ❌ {r.failed}{r.totalTests - r.passed - r.failed > 0 ? ` · ⏳ ${r.totalTests - r.passed - r.failed} não terminaram` : ""}</span>}
                  {duration(r) && <span className="text-slate-500">{duration(r)}</span>}
                  <span className="flex flex-wrap gap-1">{chips.map((c) => <span key={c} className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">{c}</span>)}</span>
                </button>
                {onDelete && r.status !== "RUNNING" && <button title="Apagar esta rodada do histórico" onClick={() => { if (window.confirm("Apagar esta rodada do histórico? Não apaga nada do sistema testado nem do QA Manager.")) onDelete(r.id); }} className="px-3 text-slate-500 hover:text-red-400 text-xs">🗑</button>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
