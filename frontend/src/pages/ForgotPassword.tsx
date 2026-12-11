import { useState, FormEvent } from "react";
import { Link } from "react-router-dom";
import { authApi } from "../services/resources.js";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const r: any = await authApi.forgotPassword(email.trim());
      setSent(r?.message || "Se o e-mail estiver cadastrado, enviamos um link para redefinir a senha. Ele vale por 30 minutos.");
    } catch (err) {
      setError((err as Error).message || "Não foi possível enviar agora.");
    } finally { setLoading(false); }
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg)" }}>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "40px 36px", width: "100%", maxWidth: 380, boxShadow: "var(--shadow-md)" }}>
        <h1 style={{ fontSize: 20, fontWeight: 600, color: "var(--accent)", marginBottom: 6 }}>Esqueci minha senha</h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 20 }}>
          Informe o e-mail da sua conta. Se ele estiver cadastrado, você recebe um link para escolher uma nova senha.
        </p>
        {error && (
          <div style={{ background: "var(--danger-bg)", color: "var(--danger)", border: "1px solid #FECACA", borderRadius: 6, padding: "8px 12px", fontSize: 13, marginBottom: 16 }}>{error}</div>
        )}
        {sent ? (
          <div style={{ background: "var(--success-bg, #ECFDF5)", color: "var(--success, #047857)", border: "1px solid #A7F3D0", borderRadius: 6, padding: "10px 12px", fontSize: 13, marginBottom: 16 }}>{sent}</div>
        ) : null}
        {sent ? (
          <div style={{ background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A", borderRadius: 6, padding: "10px 12px", fontSize: 13, marginBottom: 16 }}>
            <strong>Não chegou?</strong> Olhe a caixa de <strong>spam</strong>. Se o e-mail estiver lá, abra-o e clique em <strong>"Não é spam"</strong>. Assim os próximos avisos do QA Manager chegam na caixa de entrada.
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>E-mail</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="seu@email.com" autoFocus required />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: "100%", justifyContent: "center", padding: "9px", marginTop: 4 }} disabled={loading}>
              {loading ? "Enviando…" : "Enviar link"}
            </button>
          </form>
        )}
        <p style={{ fontSize: 13, textAlign: "center", marginTop: 20 }}>
          <Link to="/" style={{ color: "var(--accent)" }}>Voltar para o login</Link>
        </p>
      </div>
    </div>
  );
}
