import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

type U = { id: string; name: string; email: string; role: string; createdAt: string };
type R = { role: string; label: string; summary: string };

/** Usuários da equipe (só admin): criar, trocar perfil, redefinir senha, remover — e o que cada perfil pode. */
export default function UsersCard() {
  const [users, setUsers] = useState<U[]>([]);
  const [roles, setRoles] = useState<R[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [f, setF] = useState({ name: "", email: "", password: "", role: "QA" });

  const load = () => api.get("/users").then((r) => { setUsers(r.data.users); setRoles(r.data.roles); }).catch((e) => setMsg({ ok: false, text: apiErrorMessage(e) }));
  useEffect(() => { load(); }, []);
  const label = (r: string) => roles.find((x) => x.role === r)?.label || r;
  const run = async (fn: () => Promise<any>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); await load(); } catch (e) { setMsg({ ok: false, text: apiErrorMessage(e) }); }
  };

  const box = "bg-slate-900 border border-slate-800 rounded-xl p-4";
  const input = "bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100";
  return (
    <div className="space-y-4">
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-300" : "text-red-400"}`}>{msg.text}</p>}
      <div className={box}>
        <h2 className="font-medium mb-3">Novo usuário</h2>
        <div className="flex flex-wrap gap-2 items-end">
          <input className={input} placeholder="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className={input} placeholder="E-mail" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <input className={input} type="password" autoComplete="new-password" placeholder="Senha inicial (mín. 8)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <select className={input} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}</select>
          <button className="bg-indigo-500 hover:bg-indigo-400 text-white px-4 py-2 rounded-lg text-sm" onClick={() => run(async () => { await api.post("/users", f); setF({ name: "", email: "", password: "", role: "QA" }); }, "Usuário criado. Passe a senha inicial a ele e peça para trocar.")}>Criar</button>
        </div>
      </div>

      <div className={box}>
        <h2 className="font-medium mb-3">Equipe</h2>
        <table className="w-full text-sm text-left">
          <thead className="text-xs text-slate-500"><tr><th className="py-1">Nome</th><th>E-mail</th><th>Perfil</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-800">
                <td className="py-2">{u.name}</td>
                <td className="text-slate-300">{u.email}</td>
                <td>
                  <select className={input} value={u.role} onChange={(e) => run(() => api.put(`/users/${u.id}`, { role: e.target.value }), `Perfil de ${u.name}: ${label(e.target.value)}.`)}>
                    {roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
                  </select>
                </td>
                <td className="text-right whitespace-nowrap">
                  <button className="text-xs text-indigo-300 hover:underline mr-3" onClick={() => { const p = window.prompt(`Nova senha para ${u.name} (mín. 8 caracteres):`); if (p) run(() => api.post(`/users/${u.id}/password`, { password: p }), "Senha redefinida."); }}>Redefinir senha</button>
                  <button className="text-xs text-red-300 hover:underline" onClick={() => { if (window.confirm(`Remover ${u.name}?`)) run(() => api.delete(`/users/${u.id}`), "Usuário removido."); }}>Remover</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={box}>
        <h2 className="font-medium mb-3">O que cada perfil pode</h2>
        <ul className="text-sm space-y-2">
          {roles.map((r) => <li key={r.role}><span className="text-slate-100">{r.label}:</span> <span className="text-slate-400">{r.summary}</span></li>)}
        </ul>
      </div>
    </div>
  );
}
