import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

interface ListOpt { id: string; name: string; path: string }
const input = "w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none";

/** ClickUp: token (nunca volta para a tela) e a lista/board onde as tasks dos bugs caem. Só o Líder de QA/Admin altera. */
export default function ClickupConfigCard({ projectId }: { projectId: string }) {
  const [st, setSt] = useState<{ hasToken: boolean; listName: string | null; listPath: string | null } | null>(null);
  const [token, setToken] = useState("");
  const [lists, setLists] = useState<ListOpt[]>([]);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => api.get("/integrations/clickup/status", { params: { projectId } }).then((r) => setSt(r.data)).catch(() => setSt(null));
  useEffect(() => { if (projectId) load(); setLists([]); setPick(""); }, [projectId]);
  const run = async (name: string, fn: () => Promise<string | void>) => {
    setBusy(name); setMsg(null);
    try { const t = await fn(); if (t) setMsg({ ok: true, text: t }); } catch (e) { setMsg({ ok: false, text: apiErrorMessage(e) }); } finally { setBusy(""); }
  };
  if (!st) return null;
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mt-4 max-w-3xl">
      <div className="text-sm text-slate-200 font-medium mb-1">✅ ClickUp</div>
      <div className="text-xs text-slate-500 mb-3">Bugs viram tasks no ClickUp só quando você marca na tela de Bugs e confirma. Nada vai sozinho. Pegue o token em ClickUp → Configurações → Apps → API Token (cole só aqui, nunca no chat).</div>
      <div className="text-xs mb-3">
        Token: {st.hasToken ? <span className="text-emerald-400">salvo (criptografado)</span> : <span className="text-amber-300">não informado</span>}
        {" · "}Lista (board): {st.listName ? <span className="text-emerald-400">{st.listPath || st.listName}</span> : <span className="text-amber-300">não escolhida</span>}
      </div>
      <div className="flex flex-wrap gap-2 items-end mb-3">
        <input type="password" autoComplete="off" className={`${input} max-w-xs`} placeholder={st.hasToken ? "•••• salvo (cole outro para trocar)" : "pk_…"} value={token} onChange={(e) => setToken(e.target.value)} />
        <button disabled={!!busy || !token} onClick={() => run("token", async () => { await api.put("/integrations/clickup/config", { projectId, token }); setToken(""); await load(); return "Token salvo."; })} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs px-3 py-2 rounded-lg">Salvar token</button>
        <button disabled={!!busy || !st.hasToken} onClick={() => run("lists", async () => { const { data } = await api.get<ListOpt[]>("/integrations/clickup/lists", { params: { projectId } }); setLists(data); setPick(data[0]?.id || ""); return data.length ? `${data.length} lista(s) encontrada(s). Escolha abaixo.` : "Nenhuma lista encontrada nesse token."; })} className="border border-slate-700 hover:bg-slate-800 disabled:opacity-50 text-slate-200 text-xs px-3 py-2 rounded-lg">{busy === "lists" ? "Buscando…" : "Buscar listas (boards)"}</button>
      </div>
      {!!lists.length && (
        <div className="flex flex-wrap gap-2 items-center mb-3">
          <select className={`${input} max-w-lg`} value={pick} onChange={(e) => setPick(e.target.value)}>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
          </select>
          <button disabled={!!busy || !pick} onClick={() => run("pick", async () => { const l = lists.find((x) => x.id === pick)!; await api.put("/integrations/clickup/config", { projectId, listId: l.id, listName: l.name, listPath: l.path }); await load(); return `As tasks vão para: ${l.path}.`; })} className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs px-3 py-2 rounded-lg">Usar esta lista</button>
        </div>
      )}
      {(st.hasToken || st.listName) && <button className="text-xs text-slate-500 hover:text-red-400" onClick={() => { if (window.confirm("Remover o token e a lista do ClickUp deste projeto?")) run("rm", async () => { await api.delete("/integrations/clickup/config", { params: { projectId } }); await load(); return "ClickUp removido."; }); }}>Remover ClickUp</button>}
      {msg && <p className={`mt-2 text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</p>}
    </div>
  );
}
