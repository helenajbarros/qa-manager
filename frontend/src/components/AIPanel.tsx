import { useState } from "react";
import { api, apiErrorMessage } from "../api/client";

type Finding = { fp: string; title: string; module: string; verdict: { confidence: number; reason: string; evidence: string }; reused: boolean };
type NewCase = { kind: string; title: string; confidence: number; steps: { action: string; expected: string }[] };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const color = (n: number) => (n >= 0.8 ? "text-emerald-300" : n >= 0.6 ? "text-amber-300" : "text-slate-400");

/** Achados da IA (juíza) e casos novos: nada acontece sem a decisão da pessoa. */
export default function AIPanel({ runId, findings, cases }: { runId?: string; findings?: Finding[]; cases?: NewCase[] }) {
  const [done, setDone] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  if (!runId || (!findings?.length && !cases?.length)) return null;

  const act = async (key: string, url: string, body: any, msg: string) => {
    setErr("");
    try { await api.post(url, body); setDone((d) => ({ ...d, [key]: msg })); } catch (e) { setErr(apiErrorMessage(e)); }
  };

  return (
    <div className="mb-4 text-xs bg-slate-900 border border-slate-800 rounded-lg p-3 space-y-4">
      {err && <p className="text-red-400">{err}</p>}
      {!!findings?.length && (
        <div>
          <div className="font-medium mb-1">🧑‍⚖️ Achados da IA — passaram no robô, mas a tela parece contradizer o esperado</div>
          <p className="text-slate-400 mb-2">A IA só aponta com um trecho literal da tela. Aprovar cria o bug; descartar marca falso alarme e não volta.</p>
          {findings.map((f) => (
            <div key={f.fp} className="border border-slate-800 rounded p-2 mb-2">
              <div className="text-slate-100">{f.title} <span className={`ml-2 ${color(f.verdict.confidence)}`}>certeza {pct(f.verdict.confidence)}</span>{f.reused && <span className="ml-2 text-slate-500">(mesma tela da última vez)</span>}</div>
              <div className="text-slate-300 mt-1">{f.verdict.reason}</div>
              <div className="text-slate-400 mt-1">Evidência: “{f.verdict.evidence}”</div>
              {done[f.fp] ? <div className="mt-1 text-emerald-300">{done[f.fp]}</div> : (
                <div className="mt-2 flex gap-2">
                  <button className="bg-indigo-500 hover:bg-indigo-400 text-white px-3 py-1 rounded" onClick={() => act(f.fp, `/autopilot/${runId}/ai-finding`, { fp: f.fp, action: "aprovar" }, "Bug criado (ou já existia um aberto igual: não duplica).")}>Aprovar (criar bug)</button>
                  <button className="border border-slate-700 hover:bg-slate-800 px-3 py-1 rounded" onClick={() => act(f.fp, `/autopilot/${runId}/ai-finding`, { fp: f.fp, action: "descartar" }, "Descartado como falso alarme.")}>Descartar</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {!!cases?.length && (
        <div>
          <div className="font-medium mb-1">🧪 Casos novos da IA — negativos, de limite e de permissão</div>
          {cases.map((c, i) => (
            <div key={i} className="border border-slate-800 rounded p-2 mb-2">
              <div className="text-slate-100"><span className="text-indigo-300 mr-2">{c.kind}</span>{c.title} <span className={`ml-2 ${color(c.confidence)}`}>certeza {pct(c.confidence)}</span></div>
              <ol className="list-decimal ml-5 text-slate-300 mt-1">{c.steps.map((s, j) => <li key={j}>{s.action}{s.expected ? ` → ${s.expected}` : ""}</li>)}</ol>
              {done[`c${i}`] ? <div className="mt-1 text-emerald-300">{done[`c${i}`]}</div> : (
                <button className="mt-2 bg-indigo-500 hover:bg-indigo-400 text-white px-3 py-1 rounded" onClick={() => act(`c${i}`, `/autopilot/${runId}/ai-case`, { index: i }, "Caso criado (tag ia-sugerido).")}>Aprovar (criar caso)</button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
