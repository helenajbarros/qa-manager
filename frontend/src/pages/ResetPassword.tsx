import { useState, FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { authApi } from "../services/resources.js";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (password.length < 8) { setError("A senha precisa ter pelo menos 8 caracteres."); return; }
    if (password !== confirm) { setError("As duas senhas não são iguais."); return; }
    setLoading(true);
    try {
      await authApi.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError((err as Error).message || "Não foi possível alterar a senha.");
    } finally { setLoading(false); }
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg)" }}>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "40px 36px", width: "100%", maxWidth: 380, boxShadow: "var(--shadow-md)" }}>
        <h1 style={{ fontSize: 20, fontWeight: 600, color: "var(--accent)", marginBottom: 6 }}>Escolher nova senha</h1>
        {!token ? (
          <p style={{ fontSize: 13, color: "var(--danger)" }}>Link incompleto. Peça um novo em "Esqueci minha senha".</p>
        ) : done ? (
          <div style={{ fontSize: 13 }}>
            <div style={{ background: "var(--success-bg, #ECFDF5)", color: "var(--success, #047857)", border: "1px solid #A7F3D0", borderRadius: 6, padding: "10px 12px", marginBottom: 16 }}>Senha alterada. Entre com a nova senha.</div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {error && (
              <div style={{ background: "var(--danger-bg)", color: "var(--danger)", border: "1px solid #FECACA", borderRadius: 6, padding: "8px 12px", fontSize: 13, marginBottom: 16 }}>{error}</div>
            )}
            <div className="form-group">
              <label>Nova senha</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="mínimo 8 caracteres" autoFocus required />
            </div>
            <div className="form-group">
              <label>Repita a nova senha</label>
              <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: "100%", justifyContent: "center", padding: "9px", marginTop: 4 }} disabled={loading}>
              {loading ? "Salvando…" : "Salvar nova senha"}
            </button>
          </form>
        )}
        <p style={{ fontSize: 13, textAlign: "center", marginTop: 20 }}>
          <Link to="/" style={{ color: "var(--accent)" }}>Ir para o login</Link>
        </p>
      </div>
    </div>
  );
}
