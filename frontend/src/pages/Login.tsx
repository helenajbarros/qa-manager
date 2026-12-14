import { useState, FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";

export default function Login() {
  const [email, setEmail] = useState("admin@qa.com");
  const [password, setPassword] = useState(import.meta.env.DEV ? "123456" : "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { data } = await api.post("/auth/login", { email, password });
      localStorage.setItem("token", data.token);
      navigate("/");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Erro ao entrar");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-8"
      >
        <h1 className="text-xl font-semibold text-slate-100 mb-1">
          QA <span className="text-indigo-400">Autopilot</span>
        </h1>
        <p className="text-sm text-slate-500 mb-6">Entre na sua conta</p>

        {error && (
          <div className="mb-4 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <label className="text-xs text-slate-400">Email</label>
        <input
          className="w-full mb-4 mt-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          required
        />

        <label className="text-xs text-slate-400">Senha</label>
        <input
          className="w-full mb-6 mt-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          type="password"
          required
        />

        <button
          disabled={loading}
          className="w-full bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg transition-colors"
        >
          {loading ? "Entrando..." : "Entrar"}
        </button>

        {import.meta.env.DEV && (
          <p className="text-xs text-slate-600 mt-4 text-center">Seed (somente em desenvolvimento): admin@qa.com / 123456</p>
        )}
      </form>
    </div>
  );
}
