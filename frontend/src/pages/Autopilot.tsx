import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useProject } from "../context/ProjectContext";
import { autopilotApi } from "../services/resources";

/**
 * Primeira etapa da integração: o QA Manager controla QUEM vê o Autopilot e abre o robô numa janela própria.
 * O login do Autopilot ainda é separado. Admin sempre tem acesso; os demais só se o admin liberar em Usuários.
 */
export default function AutopilotPage() {
  const { user, isAdmin } = useAuth();
  const { currentProject } = useProject();
  const allowed = !!user?.can_autopilot;
  const [url, setUrl] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!allowed) { setLoading(false); return; }
    autopilotApi.config()
      .then((r: any) => { const u = (r?.data ?? r)?.url || ""; setUrl(u); setDraft(u); })
      .catch((e: Error) => setMsg({ ok: false, text: e.message }))
      .finally(() => setLoading(false));
  }, [allowed]);

  async function save() {
    setSaving(true); setMsg(null);
    try {
      const r: any = await autopilotApi.setConfig(draft.trim());
      const u = (r?.data ?? r)?.url ?? "";
      setUrl(u); setDraft(u);
      setMsg({ ok: true, text: u ? "Endereço salvo." : "Endereço removido." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setSaving(false); }
  }

  if (!allowed) {
    return (
      <div className="page" style={{ textAlign: "center", paddingTop: 60 }}>
        <div style={{ fontSize: 44 }}>🔒</div>
        <h2 style={{ marginTop: 8 }}>Sem acesso ao Autopilot</h2>
        <p style={{ color: "var(--text-muted)", maxWidth: 420, margin: "8px auto" }}>
          O Autopilot está liberado só para quem o administrador autorizou. Peça acesso ao administrador do sistema.
        </p>
      </div>
    );
  }

  // abre o Autopilot já no projeto em que você está (o Autopilot casa pelo vínculo de envio ou pelo nome)
  const open = () => {
    if (!url) return;
    const q = currentProject ? `?qm_project=${encodeURIComponent(String(currentProject.id))}&qm_name=${encodeURIComponent(currentProject.name)}` : "";
    window.open(`${url}/${q}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Autopilot</h1>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>O robô que explora o sistema, roda os testes e abre os bugs com evidências.</div>
        </div>
      </div>

      <div className="card" style={{ padding: 18, marginBottom: 16, maxWidth: 720 }}>
        {loading ? <div style={{ color: "var(--text-muted)" }}>Carregando…</div> : url ? (
          <>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 10 }}>
              O Autopilot abre numa janela separada, com o login dele, já no projeto que está selecionado aqui. Em breve ele passa a usar o mesmo login do QA Manager.
            </div>
            <button className="btn btn-primary" onClick={open}>Abrir o Autopilot ↗</button>
            {currentProject && <span style={{ marginLeft: 10, fontSize: 12, color: "var(--text-muted)" }}>no projeto <b>{currentProject.name}</b></span>}
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8 }}>{url}</div>
          </>
        ) : (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
            {isAdmin
              ? "O endereço do Autopilot ainda não foi configurado. Informe abaixo."
              : "O administrador ainda não configurou o endereço do Autopilot."}
          </div>
        )}
        {msg && !isAdmin && (
          <div style={{ marginTop: 10, fontSize: 13, color: msg.ok ? "var(--success, #047857)" : "var(--danger)" }}>{msg.text}</div>
        )}
      </div>

      {isAdmin && (
        <div className="card" style={{ padding: 18, maxWidth: 720 }}>
          <div style={{ fontWeight: 500, marginBottom: 4 }}>Configuração (só admin)</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 10 }}>
            Endereço onde o Autopilot está rodando, por exemplo <code>http://localhost:5173</code> no seu computador.
            Quem pode ver este menu é definido em <strong>Usuários</strong>, na coluna "Autopilot".
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="http://localhost:5173"
              style={{ flex: 1 }} />
            <button className="btn btn-primary" onClick={save} disabled={saving || draft.trim() === url}>
              {saving ? "Salvando…" : "Salvar"}
            </button>
          </div>
          {msg && <div style={{ marginTop: 8, fontSize: 13, color: msg.ok ? "var(--success, #047857)" : "var(--danger)" }}>{msg.text}</div>}
        </div>
      )}
    </div>
  );
}
