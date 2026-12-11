import { useEffect, useState } from "react";
import { api } from "../api/client";

const NAMES: Record<string, string> = { robo: "Robô (regras)", ia: "IA" };
const METRICS: { key: string; label: string }[] = [
  { key: "pages", label: "Telas descobertas" },
  { key: "clicks", label: "Cliques" },
  { key: "formsFilled", label: "Formulários preenchidos" },
  { key: "modals", label: "Janelas abertas" },
  { key: "newScreens", label: "Telas novas" },
  { key: "tests", label: "Testes" },
  { key: "passed", label: "Passaram" },
  { key: "systemFailures", label: "Falhas do sistema (bugs)" },
  { key: "testFailures", label: "Falhas do teste (falso alarme)" },
];

/** Compara robô × IA com barras simples (média por rodada). */
export default function EfficacyCard({ projectId }: { projectId: string }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setData(null); setErr("");
    api.get("/autopilot/efficacy", { params: { projectId } }).then((r) => setData(r.data)).catch((e) => setErr(e?.response?.data?.error || "Erro ao carregar."));
  }, [projectId]);
  if (err) return <p className="text-sm text-red-400">{err}</p>;
  if (!data) return <p className="text-sm text-slate-400">Carregando…</p>;
  const groups: any[] = data.byExplorer || [];
  const d = data.iaDiag;
  const diag = d && !d.counted && (
    <div className="text-xs bg-slate-900 border border-slate-700 rounded-lg p-3 text-slate-300 space-y-1">
      <div className="font-medium text-slate-200">Por que a IA não aparece</div>
      {!d.asked && <div>Nenhuma rodada foi iniciada com “Explorar com” = IA neste projeto.</div>}
      {d.running > 0 && <div>{d.running} rodada(s) com IA ainda rodando: só entram aqui depois de concluídas.</div>}
      {d.cancelled > 0 && <div>{d.cancelled} rodada(s) com IA foram canceladas: rodada cancelada não entra na comparação.</div>}
      {d.failed > 0 && <div>{d.failed} rodada(s) com IA falharam.</div>}
      {d.ranAsRobot > 0 && <div>{d.ranAsRobot} rodada(s) pediram IA mas rodaram como robô (chave da IA não configurada ou sem IA disponível). Confira em “Chave da IA”.</div>}
    </div>
  );
  if (!groups.length) return <p className="text-sm text-slate-400">Ainda não há rodadas concluídas com a opção “Explorar com”. Rode o Autopilot (de preferência “Os dois”) para comparar.</p>;
  const colorOf = (e: string) => (e === "ia" ? "bg-emerald-400" : "bg-indigo-400");
  const hasIA = groups.some((g) => g.explorer === "ia");
  const hasRobo = groups.some((g) => g.explorer !== "ia");
  const avg = (g: any, k: string) => (g.runs ? Number(g[k] || 0) / g.runs : 0);
  return (
    <div className="space-y-5">
      <p className="text-xs text-slate-400">Média por rodada. “Falhas do sistema” são bugs prováveis; “falhas do teste” são falsos alarmes — quanto menos, melhor.</p>
      {diag}
      {!(hasIA && hasRobo) && (
        <div className="text-xs bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-lg p-3">
          Só há rodadas do {hasRobo ? "robô" : "IA"} até agora, então não dá para comparar. Para comparar, rode o Autopilot em “Explorar com” → <b>{hasRobo ? "IA" : "Robô"}</b> (ou “Os dois”) no mesmo projeto.
        </div>
      )}
      <div className="text-xs text-slate-400">
        <b className="text-indigo-300">Roxo = Robô</b> (explora só com regras, sem custo de IA) · <b className="text-emerald-300">Verde = IA</b> (a IA decide onde clicar e o que preencher). Em cada métrica a barra maior é a referência; o número ao lado é a média por rodada.
      </div>
      <div className="flex gap-4 text-xs">
        {groups.map((g) => (
          <span key={g.explorer} className="flex items-center gap-1"><span className={`inline-block w-3 h-3 rounded ${colorOf(g.explorer)}`} />{NAMES[g.explorer] || g.explorer} ({g.runs} rodada{g.runs > 1 ? "s" : ""}{g.aiCalls ? `, ${g.aiCalls} chamadas de IA` : ""})</span>
        ))}
      </div>
      {METRICS.map((m) => {
        const max = Math.max(1, ...groups.map((g) => avg(g, m.key)));
        return (
          <div key={m.key}>
            <div className="text-sm text-slate-300 mb-1">{m.label}</div>
            {groups.map((g) => {
              const v = avg(g, m.key);
              return (
                <div key={g.explorer} className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] text-slate-500 w-12">{g.explorer === "ia" ? "IA" : "Robô"}</span>
                  <div className="flex-1 bg-slate-800 rounded h-3"><div className={`h-3 rounded ${colorOf(g.explorer)}`} style={{ width: `${(v / max) * 100}%` }} /></div>
                  <span className="text-xs text-slate-400 w-12 text-right">{v.toFixed(1)}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
