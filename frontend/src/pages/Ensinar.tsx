import { useEffect, useRef, useState } from "react";
import { api, downloadFile } from "../api/client";
import ProjectSelect, { useProject } from "../components/ProjectSelect";

type Msg = { id: string; from: "eu" | "robo"; text: string; at: string };
type Rule = { id: string; text: string };
type Proposal = { id: string; kind: string; text: string; why: string; steps?: { action: string; expected: string }[] };
type Doc = { id?: string; filename: string; chars: number; rules: number; cases: number; usedAI: boolean; at: string };
type Memory = { ignored: { id: string; label: string }[]; rules: Rule[]; proposals: Proposal[]; publicPaths: { id: string; path: string }[] };

const TABS = ["Conversa", "Regras", "Sugestões", "Documentos", "Ignorados", "Documento gerado"] as const;
type Tab = (typeof TABS)[number];

const arr = (x: any) => (Array.isArray(x) ? x : []);
const HELLO = "Me ensine sobre o sistema. Ex.: “Regra: o desconto máximo é 10%”, “O campo CPF usa {{cpf_valido}}”, “A tela /ajuda é pública”. Digite “ajuda” para ver mais.";

export default function Ensinar() {
  const { projects, projectId, setProjectId, project, loaded } = useProject();
  const [tab, setTab] = useState<Tab>("Conversa");
  const [mem, setMem] = useState<Memory>({ ignored: [], rules: [], proposals: [], publicPaths: [] });
  const [chat, setChat] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ kind: "chat" | "rule"; id: string; text: string } | null>(null);
  const [ruleText, setRuleText] = useState("");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [pasted, setPasted] = useState("");
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  async function loadAll() {
    if (!projectId) return;
    const [m, c, d] = await Promise.all([
      api.get(`/autopilot/memory?projectId=${projectId}`).catch(() => null),
      api.get(`/autopilot/chat/history?projectId=${projectId}`).catch(() => null),
      api.get(`/autopilot/docs?projectId=${projectId}`).catch(() => null),
    ]);
    if (m) setMem({ ignored: arr(m.data?.ignored), rules: arr(m.data?.rules), proposals: arr(m.data?.proposals), publicPaths: arr(m.data?.publicPaths) });
    setChat(arr(c?.data));
    setDocs(arr(d?.data));
  }

  useEffect(() => {
    setChat([]); setMem({ ignored: [], rules: [], proposals: [], publicPaths: [] }); setDocs([]); setEditing(null); setMsg("");
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [chat.length, tab]);

  const flash = (s: string) => { setMsg(s); setTimeout(() => setMsg(""), 5000); };
  const err = (e: any, d: string) => flash(e?.response?.data?.error || d);

  async function send() {
    const t = text.trim();
    if (!t || busy || !projectId) return;
    setBusy(true); setText("");
    try {
      const { data } = await api.post("/autopilot/chat", { projectId, message: t });
      setChat((c) => [...c, ...arr(data.messages)]);
      if (data.learned) loadAll();
    } catch (e) { err(e, "Não consegui responder agora."); setText(t); } finally { setBusy(false); }
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      if (editing.kind === "chat") await api.put(`/autopilot/chat/history/${editing.id}`, { projectId, text: editing.text });
      else await api.put(`/autopilot/memory/rules/${editing.id}`, { projectId, text: editing.text });
      setEditing(null); await loadAll();
    } catch (e) { err(e, "Não consegui salvar."); }
  }

  async function delMsg(id: string) { await api.delete(`/autopilot/chat/history/${id}?projectId=${projectId}`); setChat((c) => c.filter((m) => m.id !== id)); }
  async function clearChat() { if (!confirm("Apagar toda a conversa deste projeto? (as regras aprendidas continuam)")) return; await api.delete(`/autopilot/chat/history?projectId=${projectId}`); setChat([]); }
  async function addRule() {
    if (!ruleText.trim()) return;
    try { await api.post("/autopilot/memory/rules", { projectId, text: ruleText }); setRuleText(""); await loadAll(); } catch (e) { err(e, "Não consegui adicionar."); }
  }
  async function removeMem(id: string) { await api.delete(`/autopilot/memory/${id}`); await loadAll(); }
  async function resolve(id: string, accept: boolean) { await api.post(`/autopilot/memory/proposals/${id}/${accept ? "accept" : "reject"}`, { projectId }); await loadAll(); }

  async function sendDoc(filename: string, body: { contentBase64?: string; text?: string }) {
    setBusy(true);
    try {
      const { data } = await api.post("/autopilot/docs", { projectId, filename, ...body });
      flash(`Li “${filename}”: ${data.rules} regra(s) e ${data.cases} caso(s) sugeridos. Veja em Sugestões.`);
      setPasted(""); await loadAll(); setTab("Sugestões");
    } catch (e) { err(e, "Não consegui ler o documento."); } finally { setBusy(false); }
  }
  async function onFile(f?: File | null) {
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return flash("Arquivo maior que 8 MB.");
    if (/\.(txt|md|csv|json|log|html?)$/i.test(f.name)) return sendDoc(f.name, { text: await f.text() });
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    await sendDoc(f.name, { contentBase64: btoa(bin) });
    if (fileRef.current) fileRef.current.value = "";
  }
  async function delDoc(id?: string) { if (!id) return; await api.delete(`/autopilot/docs/${id}?projectId=${projectId}`); await loadAll(); }
  const dl = (format: string, name: string) => downloadFile(`/autopilot/knowledge-doc?projectId=${projectId}&format=${format}`, name).catch((e) => err(e, "Não consegui gerar o documento."));

  const btn = "px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50";
  const input = "flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1";
  const small = "underline opacity-70 text-xs";

  if (loaded && projects.length === 0) return <div className="p-6">Crie um projeto primeiro (menu Projetos).</div>;

  return (
    <div className="max-w-4xl">
      <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
        <h1 className="text-2xl font-bold">🎓 Ensinar o robô</h1>
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
      </div>
      <p className="text-sm opacity-70 mb-3">Tudo aqui vale só para o projeto <b>{project?.name || "—"}</b>. O que você ensina (conversa, regras, documentos) é usado pelo Autopilot nas próximas rodadas.</p>
      <div className="flex gap-1 mb-3 flex-wrap">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-1 rounded text-sm ${tab === t ? "bg-indigo-600" : "bg-slate-800 hover:bg-slate-700"}`}>
            {t}{t === "Regras" ? ` (${mem.rules.length})` : t === "Sugestões" && mem.proposals.length ? ` (${mem.proposals.length})` : t === "Documentos" ? ` (${docs.length})` : ""}
          </button>
        ))}
      </div>
      {msg && <div className="mb-3 text-sm rounded border border-amber-500/40 bg-amber-500/10 p-2">{msg}</div>}

      {tab === "Conversa" && (
        <div>
          <div className="max-h-[28rem] overflow-auto space-y-1 text-sm bg-slate-900 rounded p-3">
            <div className="text-slate-400"><b>Robô:</b> {HELLO}</div>
            {chat.map((m) => (
              <div key={m.id} className={`group ${m.from === "eu" ? "text-sky-300" : "text-slate-200"}`}>
                {editing?.kind === "chat" && editing.id === m.id ? (
                  <div className="flex gap-2"><input autoFocus value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} className={input} /><button className={btn} onClick={saveEdit}>Salvar</button><button className={small} onClick={() => setEditing(null)}>cancelar</button></div>
                ) : (
                  <div className="flex justify-between gap-2">
                    <span><b>{m.from === "eu" ? "Você" : "Robô"}:</b> <span className="whitespace-pre-wrap">{m.text}</span></span>
                    <span className="shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 space-x-2">
                      <button className={small} onClick={() => setEditing({ kind: "chat", id: m.id, text: m.text })}>editar</button>
                      <button className={small} onClick={() => delMsg(m.id)}>excluir</button>
                    </span>
                  </div>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <div className="flex gap-2 mt-2">
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }} placeholder="Ex.: Regra: o desconto máximo é 10%" className={input} />
            <button onClick={send} disabled={busy} className={btn}>Enviar</button>
            <button onClick={clearChat} className={small}>limpar conversa</button>
          </div>
          <div className="text-xs opacity-60 mt-2">Editar/excluir uma mensagem muda só o histórico. Para mudar uma regra aprendida, use a aba Regras.</div>
        </div>
      )}

      {tab === "Regras" && (
        <div>
          <div className="text-xs opacity-70 mb-2">Regras de negócio deste projeto (a IA e o motor de regras usam para julgar as telas). Aprendidas pela conversa, por documentos aceitos ou escritas aqui.</div>
          <div className="flex gap-2 mb-2"><input value={ruleText} onChange={(e) => setRuleText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addRule(); }} placeholder="Ex.: Pedido cancelado não pode ser editado" className={input} /><button onClick={addRule} className={btn}>Adicionar</button></div>
          {mem.rules.length === 0 && <div className="text-sm opacity-60">Nenhuma regra ainda.</div>}
          {mem.rules.map((r) => (
            <div key={r.id} className="mt-1 text-sm flex justify-between gap-2">
              {editing?.kind === "rule" && editing.id === r.id ? (
                <div className="flex gap-2 flex-1"><input autoFocus value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} className={input} /><button className={btn} onClick={saveEdit}>Salvar</button><button className={small} onClick={() => setEditing(null)}>cancelar</button></div>
              ) : (
                <><span>• {r.text}</span><span className="shrink-0 space-x-2"><button className={small} onClick={() => setEditing({ kind: "rule", id: r.id, text: r.text })}>editar</button><button className={small} onClick={() => removeMem(r.id)}>remover</button></span></>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === "Sugestões" && (
        <div>
          <div className="text-xs opacity-70 mb-2">O robô só aprende o que você aceita. Vem de observação das telas e de documentos lidos.</div>
          {mem.proposals.length === 0 && <div className="text-sm opacity-60">Nenhuma sugestão pendente.</div>}
          {mem.proposals.map((p) => (
            <div key={p.id} className="mt-2 text-sm rounded border border-slate-700 p-2">
              <div className="flex justify-between gap-2">
                <span>{p.kind === "public" ? "Tela pública" : p.kind === "case" ? "Caso de teste" : "Regra"}: {p.text}</span>
                <span className="shrink-0 space-x-2"><button className="underline text-emerald-300" onClick={() => resolve(p.id, true)}>aceitar</button><button className="underline opacity-70" onClick={() => resolve(p.id, false)}>recusar</button></span>
              </div>
              <div className="text-xs opacity-60">{p.why}</div>
              {p.steps && <ol className="text-xs opacity-80 list-decimal ml-5 mt-1">{p.steps.map((s, i) => <li key={i}>{s.action} → {s.expected}</li>)}</ol>}
            </div>
          ))}
        </div>
      )}

      {tab === "Documentos" && (
        <div>
          <div className="text-xs opacity-70 mb-2">Envie requisitos, regulamentos, manuais (txt, md, docx, pdf, xlsx — até 8 MB). O robô lê e <b>sugere</b> regras e casos; nada vira regra sem você aceitar. PDF escaneado (imagem) não é lido.</div>
          <input ref={fileRef} type="file" accept=".txt,.md,.csv,.json,.log,.html,.htm,.docx,.pdf,.xlsx" onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" disabled={busy} />
          <div className="mt-3 text-xs opacity-70">Ou cole um texto:</div>
          <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={4} className={`${input} w-full mt-1`} placeholder="Cole aqui requisitos ou regras de negócio" />
          <button className={`${btn} mt-1`} disabled={busy || pasted.trim().length < 20} onClick={() => sendDoc(`texto-colado-${new Date().toISOString().slice(0, 10)}.txt`, { text: pasted })}>Ler texto</button>
          {busy && <span className="ml-2 text-xs opacity-70">lendo…</span>}
          <div className="mt-4 font-semibold text-sm">Já lidos</div>
          {docs.length === 0 && <div className="text-sm opacity-60">Nenhum documento.</div>}
          {docs.map((d, i) => (
            <div key={d.id || i} className="mt-1 text-sm flex justify-between gap-2"><span>📄 {d.filename} <span className="opacity-60 text-xs">— {d.rules} regra(s), {d.cases} caso(s){d.usedAI ? ", com IA" : ""}</span></span><button className={small} onClick={() => delDoc(d.id)}>remover da lista</button></div>
          ))}
        </div>
      )}

      {tab === "Ignorados" && (
        <div>
          <div className="text-xs opacity-70 mb-2">Falsos alarmes (não são mais reportados) e telas públicas (o robô não cobra login nelas).</div>
          <div className="font-semibold text-sm">Falsos alarmes</div>
          {mem.ignored.length === 0 && <div className="text-sm opacity-60">Nenhum.</div>}
          {mem.ignored.map((i) => <div key={i.id} className="mt-1 text-sm flex justify-between gap-2"><span className="truncate">• {i.label}</span><button className={small} onClick={() => removeMem(i.id)}>voltar a avisar</button></div>)}
          <div className="font-semibold text-sm mt-4">Telas públicas</div>
          {mem.publicPaths.length === 0 && <div className="text-sm opacity-60">Nenhuma.</div>}
          {mem.publicPaths.map((p) => <div key={p.id} className="mt-1 text-sm flex justify-between gap-2"><span>• {p.path}</span><button className={small} onClick={() => removeMem(p.id)}>remover</button></div>)}
        </div>
      )}

      {tab === "Documento gerado" && (
        <div>
          <div className="text-sm mb-3">Gera um documento de <b>regras de negócio e requisitos</b> de “{project?.name}” com tudo que foi ensinado (regras, telas públicas, documentos lidos, casos aceitos).</div>
          <div className="flex gap-2 flex-wrap">
            <button className={btn} onClick={() => dl("pdf", "regras.pdf")}>PDF</button>
            <button className={btn} onClick={() => dl("docx", "regras.docx")}>Word</button>
            <button className={btn} onClick={() => dl("html", "regras.html")}>HTML</button>
            <button className={btn} onClick={() => dl("md", "regras.md")}>Markdown</button>
          </div>
        </div>
      )}
    </div>
  );
}
