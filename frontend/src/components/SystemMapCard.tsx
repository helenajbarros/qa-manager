import { useEffect, useState } from "react";
import { api } from "../api/client";

const label = (x: any) => (typeof x === "string" ? x : x?.path && x?.title && !String(x.title).startsWith("Parque") ? `${x.path} (${x.title})` : x?.path || x?.title || x?.url || x?.label || x?.name || JSON.stringify(x));

/** Mapa do sistema: menu/telas/janelas por perfil, ligações entre casos e o que mudou. */
export default function SystemMapCard({ projectId }: { projectId: string }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setData(null); setErr("");
    api.get("/autopilot/system-map", { params: { projectId } }).then((r) => setData(r.data)).catch((e) => setErr(e?.response?.data?.error || "Erro ao carregar."));
  }, [projectId]);
  if (err) return <p className="text-sm text-red-400">{err}</p>;
  if (!data) return <p className="text-sm text-slate-400">Carregando…</p>;
  const box = "bg-slate-900 border border-slate-800 rounded-xl p-4";
  return (
    <div className="space-y-5">
      <section className={box}>
        <h2 className="font-medium mb-2">Telas, menu e janelas por perfil</h2>
        {!data.profiles?.length && <p className="text-sm text-slate-400">Nenhuma rodada concluída ainda.</p>}
        {data.profiles?.map((p: any) => (
          <details key={p.profile} className="mb-2">
            <summary className="cursor-pointer text-sm text-indigo-200">{p.profile} — {p.menu.length} itens de menu, {p.screens.length} telas, {p.modals.length} janelas</summary>
            <div className="text-xs text-slate-300 mt-2 space-y-2">
              <div><b>Menu:</b> {p.menu.map(label).join(" · ") || "—"}</div>
              <div><b>Telas:</b> {p.screens.map(label).join(" · ") || "—"}</div>
              <div><b>Janelas:</b> {p.modals.map((m: any) => `${m.title || label(m)}${m.fields?.length ? ` (${m.fields.length} campos)` : ""}`).join(" · ") || "—"}</div>
            </div>
          </details>
        ))}
      </section>
      <section className={box}>
        <h2 className="font-medium mb-2">Ligações entre os passos {data.links?.source ? <span className="text-xs text-slate-400">({data.links.source})</span> : null}</h2>
        {!data.links?.links?.length && <p className="text-sm text-slate-400">Sem ligações ainda (aparecem quando os casos têm pré-requisitos).</p>}
        <ul className="text-sm space-y-1">
          {data.links?.links?.map((l: any, i: number) => (
            <li key={i}><span className="text-slate-100">{l.to}</span> <span className="text-slate-500">precisa de</span> <span className="text-slate-100">{l.from}</span> <span className="text-xs text-slate-400">— {l.why} [{l.source}]</span></li>
          ))}
        </ul>
      </section>
      <section className={box}>
        <h2 className="font-medium mb-2">O que mudou (UX e regras)</h2>
        {!data.changes?.length && <p className="text-sm text-slate-400">Nenhuma mudança detectada entre as rodadas.</p>}
        {data.changes?.map((c: any, i: number) => (
          <div key={i} className="text-xs text-slate-300 mb-2">
            <b>{new Date(c.at).toLocaleString("pt-BR")}</b> · {c.profile}
            {c.newPages.length > 0 && <div className="text-emerald-300">+ telas: {c.newPages.map(label).join(", ")}</div>}
            {c.removedPages.length > 0 && <div className="text-red-300">− telas: {c.removedPages.map(label).join(", ")}</div>}
            {c.newMenu.length > 0 && <div className="text-emerald-300">+ menu: {c.newMenu.map(label).join(", ")}</div>}
            {c.removedMenu.length > 0 && <div className="text-red-300">− menu: {c.removedMenu.map(label).join(", ")}</div>}
            {c.newFields.length > 0 && <div className="text-emerald-300">+ campos: {c.newFields.map(label).join(", ")}</div>}
          </div>
        ))}
      </section>
    </div>
  );
}
