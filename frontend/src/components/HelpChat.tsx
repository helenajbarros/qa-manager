import { useEffect, useRef, useState } from "react";
import { helpApi } from "../services/resources";
import { useProject } from "../context/ProjectContext";
import ChatBugIcon from "./ChatBugIcon";

interface Msg { from: "me" | "bot"; text: string; mode?: "ia" | "basico"; sources?: string[] }

const PROJECT_SUGGESTIONS = ["Quais módulos o projeto tem?", "O que o robô aprendeu?", "Quantos bugs tem?"];
const SUGGESTIONS = [
  "Como crio um bug?",
  "Como vinculo um bug a um caso de teste?",
  "O e-mail caiu no spam, e agora?",
  "Como funciona o ClickUp aqui?",
];

// reconhecimento de voz do navegador (Chrome/Edge). Sem suporte, o botão do microfone some.
const SR: any = typeof window !== "undefined" ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;

export default function HelpChat() {
  const { currentProject } = useProject();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [ai, setAi] = useState<boolean | null>(null);
  const recRef = useRef<any>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || ai !== null) return;
    helpApi.status().then((r: any) => setAi(!!(r?.data ?? r)?.ai)).catch(() => setAi(false));
  }, [open, ai]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => () => { try { recRef.current?.stop(); } catch { /* ignore */ } }, []);

  async function send(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    setMsgs(m => [...m, { from: "me", text: question }]);
    setText(""); setBusy(true);
    try {
      const r: any = await helpApi.ask(question, currentProject?.id ?? null);
      const d = r?.data ?? r;
      setMsgs(m => [...m, { from: "bot", text: d.answer, mode: d.mode, sources: d.sources }]);
    } catch (e) {
      setMsgs(m => [...m, { from: "bot", text: (e as Error).message || "Não consegui responder agora. Tente de novo." }]);
    } finally { setBusy(false); }
  }

  function toggleMic() {
    if (!SR) return;
    if (listening) { try { recRef.current?.stop(); } catch { /* ignore */ } return; }
    const rec = new SR();
    rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = false;
    rec.onresult = (ev: any) => {
      const t = Array.from(ev.results).map((r: any) => r[0].transcript).join(" ");
      setText(t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }

  const fab: React.CSSProperties = {
    position: "fixed", right: 20, bottom: 20, zIndex: 900, border: "none", cursor: "pointer",
    background: "var(--accent)", color: "#fff", borderRadius: 999, padding: "11px 16px", fontSize: 14,
    boxShadow: "var(--shadow-md)",
  };

  if (!open) return <button style={fab} onClick={() => setOpen(true)} aria-label="Abrir o chat de ajuda"
    ><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><ChatBugIcon size={22} />Ajuda</span></button>;

  return (
    <div style={{
      position: "fixed", right: 20, bottom: 20, zIndex: 900, width: 360, maxWidth: "calc(100vw - 24px)", height: 520, maxHeight: "calc(100vh - 40px)",
      background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-md)",
      display: "flex", flexDirection: "column", overflow: "hidden",
    }} role="dialog" aria-label="Chat de ajuda">
      <div style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14, display: "flex", alignItems: "center", gap: 6, color: "var(--accent)" }}><ChatBugIcon size={20} /><span style={{ color: "var(--text)" }}>Ajuda</span></div>
          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
            {ai === null ? "…" : ai ? "Respostas com IA, só com base nos guias do sistema" : "Modo básico: busca nos guias do sistema"}
          </div>
        </div>
        <button className="btn btn-sm" onClick={() => setOpen(false)} aria-label="Fechar o chat">✕</button>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8, background: "var(--bg)" }}>
        {!msgs.length && (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
            <div style={{ marginBottom: 8 }}>
              Pergunte como usar o QA Manager{currentProject ? <> ou sobre o projeto <strong>{currentProject.name}</strong></> : null}. Você pode digitar ou falar. Por exemplo:
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {[...SUGGESTIONS.slice(0, 2), ...(currentProject ? PROJECT_SUGGESTIONS : SUGGESTIONS.slice(2))].map(s => (
                <button key={s} className="btn btn-sm" onClick={() => send(s)} style={{ fontSize: 12 }}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} style={{
            alignSelf: m.from === "me" ? "flex-end" : "flex-start", maxWidth: "92%", padding: "8px 10px", borderRadius: 10, fontSize: 13, lineHeight: 1.45,
            whiteSpace: "pre-wrap", wordBreak: "break-word",
            background: m.from === "me" ? "var(--accent-bg)" : "var(--surface)", color: "var(--text)",
            border: m.from === "me" ? "none" : "1px solid var(--border)",
          }}>
            {m.text}
            {m.from === "bot" && m.sources && m.sources.length > 0 && (
              <div style={{ marginTop: 6, fontSize: 11, color: "var(--text-muted)" }}>Fonte: {m.sources.join(" · ")}</div>
            )}
          </div>
        ))}
        {busy && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Pensando…</div>}
        <div ref={endRef} />
      </div>

      <form onSubmit={e => { e.preventDefault(); send(text); }}
        style={{ padding: 10, borderTop: "1px solid var(--border)", display: "flex", gap: 6, alignItems: "center" }}>
        <input value={text} onChange={e => setText(e.target.value)} maxLength={500}
          placeholder={listening ? "Ouvindo… fale agora" : "Escreva ou fale sua dúvida"} style={{ flex: 1 }} aria-label="Sua pergunta" />
        {SR && (
          <button type="button" className="btn" onClick={toggleMic} title={listening ? "Parar de ouvir" : "Falar"}
            aria-label={listening ? "Parar de ouvir" : "Falar a pergunta"}
            style={{ background: listening ? "var(--danger-bg)" : undefined, color: listening ? "var(--danger)" : undefined }}>
            🎤
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>Enviar</button>
      </form>
    </div>
  );
}
