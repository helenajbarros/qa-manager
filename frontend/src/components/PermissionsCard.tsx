import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

type Perm = { access: string; deny: string; create: string; edit: string; remove: string };
const EMPTY: Perm = { access: "", deny: "", create: "", edit: "", remove: "" };
const FIELDS: { key: keyof Perm; label: string; hint: string }[] = [
  { key: "access", label: "Acessa", hint: "/startups, /editais" },
  { key: "deny", label: "NÃO acessa", hint: "/usuarios, /financas" },
  { key: "create", label: "Pode criar em", hint: "/startups" },
  { key: "edit", label: "Pode editar em", hint: "/startups" },
  { key: "remove", label: "Pode excluir em", hint: "(nenhuma)" },
];
const input = "w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-xs font-mono";

/** Declara, por perfil, o que acessa e onde pode criar/editar/excluir. O robô confere sem alterar nada. */
export default function PermissionsCard({ projectId }: { projectId: string }) {
  const [profiles, setProfiles] = useState<string[]>([]);
  const [data, setData] = useState<Record<string, Perm>>({});
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    setMsg("");
    setErr("");
    if (!projectId) return;
    api.get("/autopilot/permissions", { params: { projectId } }).then(({ data: d }) => {
      const m: Record<string, Perm> = {};
      const names: string[] = [...new Set<string>([...(d.profiles || []), ...Object.keys(d.matrix || {})])];
      for (const n of names) {
        const p = d.matrix?.[n] || {};
        m[n] = { access: (p.access || []).join(", "), deny: (p.deny || []).join(", "), create: (p.create || []).join(", "), edit: (p.edit || []).join(", "), remove: (p.remove || []).join(", ") };
      }
      setProfiles(names);
      setData(m);
    }).catch(() => {});
  }, [projectId]);

  const declared = profiles.filter((n) => Object.values(data[n] || EMPTY).some((v) => v.trim())).length;

  async function save() {
    setMsg("");
    setErr("");
    try {
      const matrix: Record<string, unknown> = {};
      for (const n of profiles) matrix[n] = data[n] || EMPTY;
      await api.put("/autopilot/permissions", { projectId, matrix });
      setMsg("Salvo. O robô confere esta matriz em toda rodada.");
    } catch (e) {
      setErr(apiErrorMessage(e, "Não consegui salvar."));
    }
  }

  return (
    <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} className="bg-slate-900 border border-slate-800 rounded-xl p-5 mb-6">
      <summary className="cursor-pointer select-none">
        <span className="font-medium">Permissões por perfil</span>
        <span className="ml-2 text-xs text-slate-500">{declared ? `${declared} perfil(is) declarado(s)` : "não configurado"}</span>
      </summary>
      <div className="mt-4 text-sm space-y-4">
        <p className="text-xs text-slate-400">
          Diga o que cada perfil pode fazer. O robô entra com cada um, abre as telas e confere: a tela abre ou é negada? os botões de criar, editar e excluir aparecem? Se algo divergir do que você declarou, abre um bug [SEGURANÇA]. Ele não clica nesses botões, só confere se existem. Use endereços (copie da barra do navegador) separados por vírgula.
        </p>
        {profiles.length === 0 && <div className="text-xs text-amber-300">Cadastre os perfis (um login para cada) em Massa de dados; eles aparecem aqui.</div>}
        {profiles.map((n) => (
          <div key={n} className="border border-slate-800 rounded-lg p-3">
            <div className="font-medium text-sm mb-2">Perfil “{n}”</div>
            <div className="grid md:grid-cols-2 gap-3">
              {FIELDS.map((f) => (
                <label key={f.key} className="text-xs text-slate-400">
                  {f.label}
                  <input
                    className={input + " mt-1"}
                    value={(data[n] || EMPTY)[f.key]}
                    placeholder={f.hint}
                    onChange={(e) => setData({ ...data, [n]: { ...(data[n] || EMPTY), [f.key]: e.target.value } })}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
        {profiles.length > 0 && (
          <div className="flex items-center gap-3">
            <button onClick={save} className="text-xs bg-indigo-500 hover:bg-indigo-400 text-white px-4 py-2 rounded-lg">Salvar permissões</button>
            {msg && <span className="text-xs text-emerald-400">{msg}</span>}
            {err && <span className="text-xs text-red-400">{err}</span>}
          </div>
        )}
      </div>
    </details>
  );
}
