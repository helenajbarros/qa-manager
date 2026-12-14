import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

interface Entry { key: string; url: string; text: string; firstSeen: string; lastSeen: string; gone?: boolean }
const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const pathOf = (u: string) => { try { return new URL(u).pathname; } catch { return u; } };

/** O que o robô criou no sistema testado (itens com a tag), visto nas conferências de cada rodada que grava dados. */
export default function OwnItemsCard({ projectId }: { projectId: string }) {
  const [data, setData] = useState<{ tag: string; items: Entry[] } | null>(null);
  const [err, setErr] = useState("");
  const load = () => api.get("/autopilot/own-items", { params: { projectId } }).then((r) => setData(r.data)).catch((e) => setErr(apiErrorMessage(e)));
  useEffect(() => { setData(null); setErr(""); load(); }, [projectId]);
  if (err) return <p className="text-sm text-red-400">{err}</p>;
  if (!data) return <p className="text-sm text-slate-400">Carregando…</p>;
  const present = data.items.filter((i) => !i.gone);
  const gone = data.items.length - present.length;
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
      <div>
        <h2 className="text-sm font-medium">Dados que o robô criou no sistema (tag {data.tag})</h2>
        <p className="text-xs text-slate-400 mt-1">Preenchido ao fim de cada rodada que grava dados (Preencher e avançar / Enviar formulários). Serve para você saber o que existe no sistema e limpar depois. “Não encontrado mais” = não apareceu na última conferência da tela (foi apagado ou a tela mudou).</p>
      </div>
      <div className="text-xs text-slate-300">{present.length} no sistema · {gone} não encontrado(s) mais</div>
      {!data.items.length && <p className="text-sm text-slate-400">Ainda não há registro. Rode com “Preencher e avançar” ou “Enviar os formulários” (fora de “Só conferir”).</p>}
      {!!data.items.length && (
        <table className="w-full text-xs text-left">
          <thead className="text-slate-500"><tr><th className="py-1">Item</th><th>Tela</th><th>Visto pela 1ª vez</th><th>Última conferência</th><th>Situação</th></tr></thead>
          <tbody>
            {data.items.map((i) => (
              <tr key={i.key} className="border-t border-slate-800">
                <td className="py-1 text-slate-200 max-w-[22rem] truncate" title={i.text}>{i.text}</td>
                <td className="text-slate-400">{pathOf(i.url)}</td>
                <td className="text-slate-400">{fmt(i.firstSeen)}</td>
                <td className="text-slate-400">{fmt(i.lastSeen)}</td>
                <td className={i.gone ? "text-slate-500" : "text-emerald-300"}>{i.gone ? "não encontrado mais" : "no sistema"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!data.items.length && <button className="text-xs text-red-300 hover:underline" onClick={async () => { if (window.confirm("Esquecer este registro? Não apaga nada no sistema testado.")) { await api.delete("/autopilot/own-items", { params: { projectId } }); load(); } }}>limpar este registro (não apaga no sistema)</button>}
    </div>
  );
}
