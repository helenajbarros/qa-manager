import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

interface BugLite { id: string; title: string; externalIssueUrl?: string | null }
interface SendResult { sent: { bugId: string; title: string; url: string }[]; skipped: { bugId: string; title: string; reason: string }[]; failed: { bugId: string; title: string; error: string }[] }

export const inClickup = (b: BugLite) => /clickup\.com/i.test(String(b.externalIssueUrl || ""));

/** Barra "Enviar ao ClickUp": você marca os bugs nas caixinhas e confirma; nada vai sozinho. */
export default function ClickupBar({ projectId, bugs, selected, setSelected, onSent }: { projectId: string; bugs: BugLite[]; selected: Set<string>; setSelected: (s: Set<string>) => void; onSent: (r: SendResult) => void }) {
  const [st, setSt] = useState<{ hasToken: boolean; listName: string | null; listPath: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (projectId) api.get("/integrations/clickup/status", { params: { projectId } }).then((r) => setSt(r.data)).catch(() => setSt(null)); }, [projectId]);
  if (!st) return null;
  const pending = bugs.filter((b) => !inClickup(b));
  const count = [...selected].filter((id) => pending.some((b) => b.id === id)).length;
  const configured = st.hasToken && !!st.listName;

  async function send() {
    const ids = [...selected].filter((id) => pending.some((b) => b.id === id));
    if (!ids.length) return;
    if (!window.confirm(`Enviar ${ids.length} bug(s) como task para a lista “${st!.listPath || st!.listName}” do ClickUp?\n\nSó vai o que você marcou. Bugs que já foram ao ClickUp são pulados.`)) return;
    setBusy(true); setMsg(null);
    try {
      const { data } = await api.post<SendResult>("/integrations/clickup/send", { projectId, bugIds: ids });
      onSent(data);
      setSelected(new Set());
      setMsg({ ok: !data.failed.length, text: `${data.sent.length} task(s) criada(s) no ClickUp${data.skipped.length ? `, ${data.skipped.length} já estavam lá` : ""}${data.failed.length ? `. Falhou: ${data.failed.slice(0, 2).map((f) => f.error).join("; ")}` : "."}` });
    } catch (e) { setMsg({ ok: false, text: apiErrorMessage(e) }); } finally { setBusy(false); }
  }

  return (
    <div className="mb-4 bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs text-slate-300 flex flex-wrap items-center gap-3">
      <b className="text-slate-100">ClickUp</b>
      {!configured ? (
        <span className="text-amber-300">Não configurado: em Integrações → ClickUp informe o token e escolha a lista (board) onde as tasks vão cair.</span>
      ) : (
        <>
          <span>Lista: <b className="text-slate-100">{st.listName}</b></span>
          <span className="text-slate-500">{count} marcado(s)</span>
          <button className="text-indigo-300 hover:underline" onClick={() => setSelected(new Set(pending.map((b) => b.id)))}>marcar todos desta tela ({pending.length})</button>
          {count > 0 && <button className="text-slate-400 hover:underline" onClick={() => setSelected(new Set())}>limpar</button>}
          <button disabled={busy || !count} onClick={send} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white px-3 py-1.5 rounded-lg">{busy ? "Enviando…" : "Enviar ao ClickUp como task"}</button>
        </>
      )}
      {msg && <span className={msg.ok ? "text-emerald-300" : "text-red-300"}>{msg.text}</span>}
    </div>
  );
}
