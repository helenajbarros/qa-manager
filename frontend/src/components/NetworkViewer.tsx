import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";

interface Decoded { call: string; where: string; label?: string; fields: Record<string, string> }
interface Entry {
  n: number;
  method: string;
  url: string;
  status: number;
  type: string;
  ms?: number;
  size?: number;
  contentType?: string;
  reqBody?: string;
  body?: string;
  bodyCut?: boolean;
  error?: string;
  decoded?: Decoded[];
}
interface Log { savedAt: string; pageUrl?: string; entries: Entry[]; console: string[]; cut?: boolean }

const isData = (e: Entry) => e.type === "fetch" || e.type === "xhr";
const statusClass = (s: number) => (s === 0 ? "bg-red-500/20 text-red-300" : s >= 400 ? "bg-red-500/15 text-red-400" : s >= 300 ? "bg-amber-500/15 text-amber-400" : "bg-emerald-500/15 text-emerald-400");
const shortUrl = (u: string) => {
  try {
    const x = new URL(u, "http://x");
    return (/^https?:/i.test(u) ? x.host : "") + x.pathname + x.search;
  } catch {
    return u;
  }
};
const fmtSize = (n?: number) => (!n ? "" : n > 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);

/**
 * Rede e console de uma execução, como a aba Network do DevTools — sem abrir o DevTools.
 * Corpos já vêm mascarados (senha, token, CPF, e-mail…) e só aparecem para quem está logado.
 */
export default function NetworkViewer({ executionId, title, onClose }: { executionId: string; title?: string; onClose: () => void }) {
  const [log, setLog] = useState<Log | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"network" | "console">("network");
  const [mode, setMode] = useState<"data" | "all" | "errors">("data");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [view, setView] = useState<"resp" | "req" | "dec">("resp");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    api
      .get(`/network-logs/${executionId}`)
      .then((r) => {
        setLog(r.data);
        if (!r.data.entries.some(isData)) setMode("all");
      })
      .catch((e) => setError(e?.response?.data?.error || "Não consegui carregar o registro de rede."));
  }, [executionId]);

  const rows = useMemo(() => {
    if (!log) return [];
    const term = q.trim().toLowerCase();
    return log.entries.filter((e) => {
      if (mode === "data" && !isData(e)) return false;
      if (mode === "errors" && !(e.status === 0 || e.status >= 400)) return false;
      if (!term) return true;
      return e.url.toLowerCase().includes(term) || (e.body || "").toLowerCase().includes(term) || (e.reqBody || "").toLowerCase().includes(term);
    });
  }, [log, mode, q]);

  const cur = log?.entries.find((e) => e.n === sel) || null;

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      alert("Não consegui copiar. Selecione o texto e use Ctrl+C.");
    }
  }

  const chip = (active: boolean) => `text-xs px-2.5 py-1 rounded-full ${active ? "bg-indigo-500/20 text-indigo-200" : "bg-slate-800 text-slate-400 hover:bg-slate-700"}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-6xl h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-800 flex items-start justify-between gap-3">
          <div>
            <div className="text-slate-100 font-medium">🌐 Rede e console da execução</div>
            {title && <div className="text-xs text-slate-500 mt-1 whitespace-pre-line">{title}</div>}
            {log && (
              <div className="text-xs text-slate-600 mt-1">
                {log.entries.length} chamada(s){log.cut ? " (limite de 150 atingido)" : ""} · {new Date(log.savedAt).toLocaleString("pt-BR")}
                {log.pageUrl ? ` · tela: ${log.pageUrl}` : ""}
              </div>
            )}
          </div>
          <button onClick={onClose} className="text-sm px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300">Fechar</button>
        </div>

        {error && <div className="p-6 text-sm text-slate-400">{error}</div>}
        {!error && !log && <div className="p-6 text-sm text-slate-500">Carregando…</div>}

        {log && (
          <>
            <div className="px-4 pt-3 flex flex-wrap items-center gap-2">
              <button className={chip(tab === "network")} onClick={() => setTab("network")}>Network</button>
              <button className={chip(tab === "console")} onClick={() => setTab("console")}>Console ({log.console.length})</button>
              {tab === "network" && (
                <>
                  <span className="text-slate-700">|</span>
                  <button className={chip(mode === "data")} onClick={() => setMode("data")} title="Só chamadas de dados, como o filtro Fetch/XHR do DevTools">Fetch/XHR</button>
                  <button className={chip(mode === "all")} onClick={() => setMode("all")}>Tudo</button>
                  <button className={chip(mode === "errors")} onClick={() => setMode("errors")}>Só erros</button>
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Filtrar por endereço ou texto da resposta"
                    className="ml-auto bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 w-72"
                  />
                </>
              )}
            </div>

            {tab === "console" ? (
              <div className="flex-1 m-4 overflow-auto bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono space-y-1">
                {log.console.length === 0 && <div className="text-slate-600">Nada no console.</div>}
                {log.console.map((l, i) => (
                  <div key={i} className={/\[(error|erro)/i.test(l) ? "text-red-400" : /warning/i.test(l) ? "text-amber-400" : "text-slate-400"}>{l}</div>
                ))}
              </div>
            ) : (
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3 p-4">
                <div className="overflow-auto bg-slate-950 border border-slate-800 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-950 text-slate-500">
                      <tr><th className="text-left p-2">Método</th><th className="text-left p-2">Status</th><th className="text-left p-2">Endereço</th><th className="text-right p-2">Tempo</th><th className="text-right p-2">Tam.</th></tr>
                    </thead>
                    <tbody>
                      {rows.map((e) => (
                        <tr key={e.n} onClick={() => { setSel(e.n); setView(e.body ? "resp" : e.reqBody ? "req" : "resp"); }} className={`cursor-pointer border-t border-slate-900 hover:bg-slate-900 ${sel === e.n ? "bg-slate-900" : ""}`}>
                          <td className="p-2 text-slate-300">{e.method}</td>
                          <td className="p-2"><span className={`px-1.5 py-0.5 rounded ${statusClass(e.status)}`}>{e.status || "falhou"}</span></td>
                          <td className="p-2 text-slate-400 break-all">{shortUrl(e.url)}{e.decoded?.length ? <span className="ml-1 text-indigo-300" title="Tem parâmetro em base64 decodificado">🔓</span> : null}</td>
                          <td className="p-2 text-right text-slate-500">{e.ms ? `${e.ms} ms` : ""}</td>
                          <td className="p-2 text-right text-slate-500">{fmtSize(e.size)}</td>
                        </tr>
                      ))}
                      {rows.length === 0 && <tr><td colSpan={5} className="p-4 text-slate-600">Nenhuma chamada com esse filtro.</td></tr>}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-auto bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs">
                  {!cur && <div className="text-slate-600">Clique numa chamada para ver a resposta.</div>}
                  {cur && (
                    <div className="space-y-2">
                      <div className="text-slate-300 break-all"><span className={`px-1.5 py-0.5 rounded mr-2 ${statusClass(cur.status)}`}>{cur.status || "falhou"}</span>{cur.method} {cur.url}</div>
                      {cur.error && <div className="text-red-400">Erro de rede: {cur.error}</div>}
                      <div className="flex flex-wrap gap-2 items-center">
                        <button className={chip(view === "resp")} onClick={() => setView("resp")}>Resposta</button>
                        <button className={chip(view === "req")} onClick={() => setView("req")}>Requisição</button>
                        {!!cur.decoded?.length && <button className={chip(view === "dec")} onClick={() => setView("dec")}>Decodificado (base64)</button>}
                        <button className="ml-auto text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300" onClick={() => copy("url", cur.url)}>{copied === "url" ? "Copiado ✓" : "Copiar endereço"}</button>
                        {view !== "dec" && (
                          <button className="text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300" onClick={() => copy("body", (view === "req" ? cur.reqBody : cur.body) || "")}>{copied === "body" ? "Copiado ✓" : "Copiar texto"}</button>
                        )}
                      </div>
                      {view === "resp" && (
                        <pre className="whitespace-pre-wrap break-all text-slate-300 font-mono">{cur.body || (isData(cur) ? "(sem corpo guardado)" : "(o corpo de arquivos e páginas não é guardado)")}{cur.bodyCut ? "\n(cortado)" : ""}</pre>
                      )}
                      {view === "req" && <pre className="whitespace-pre-wrap break-all text-slate-300 font-mono">{cur.reqBody || "(sem corpo na requisição)"}</pre>}
                      {view === "dec" && (
                        <div className="space-y-2">
                          {cur.decoded?.map((d, i) => (
                            <div key={i} className="border border-slate-800 rounded p-2">
                              <div className="text-slate-500">{d.label ? `${d.label} · ` : ""}{d.where}</div>
                              {Object.entries(d.fields).map(([k, v]) => <div key={k} className="text-slate-300"><span className="text-slate-500">{k}:</span> {v}</div>)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="px-4 pb-3 text-xs text-slate-600">Segredos (senha, token, chave) e dados pessoais comuns (CPF, CNPJ, e-mail, telefone) aparecem como ***. Fica só aqui, com login; nada vai para Drive, QA Manager ou ClickUp.</div>
          </>
        )}
      </div>
    </div>
  );
}
