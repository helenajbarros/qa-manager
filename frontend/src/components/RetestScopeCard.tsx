import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

interface Link {
  from: string;
  to: string;
}
interface Mod {
  name: string;
  count: number;
  retest: boolean;
}

/** Marca, por projeto, quais módulos podem ser retestados. Os desmarcados não são executados nas próximas rodadas. */
export default function RetestScopeCard({ projectId }: { projectId: string }) {
  const [mods, setMods] = useState<Mod[]>([]);
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<Link[]>([]);
  const [autoImpact, setAutoImpact] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [registered, setRegistered] = useState<string[]>([]);
  const [newMod, setNewMod] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function load() {
    if (!projectId) return;
    try {
      const { data } = await api.get("/autopilot/scope", { params: { projectId } });
      setMods(data.modules || []);
      setLinks(data.links || []);
      setAutoImpact(data.autoImpact !== false);
      setRegistered(data.registered || []);
      setErr("");
    } catch (e) {
      setErr(apiErrorMessage(e));
    }
  }
  useEffect(() => {
    load();
  }, [projectId]);

  async function save(next: Mod[]) {
    setMods(next);
    setBusy(true);
    try {
      const { data } = await api.put("/autopilot/scope", { projectId, excluded: next.filter((m) => !m.retest).map((m) => m.name) });
      setMods(data.modules || next);
      setErr("");
    } catch (e) {
      setErr(apiErrorMessage(e));
      load();
    } finally {
      setBusy(false);
    }
  }

  async function toggleAuto(v: boolean) {
    setAutoImpact(v);
    try {
      await api.put("/autopilot/scope", { projectId, autoImpact: v });
    } catch (e) {
      setErr(apiErrorMessage(e));
      load();
    }
  }

  async function saveRegistered(next: string[]) {
    setBusy(true);
    try {
      const { data } = await api.put("/autopilot/scope", { projectId, registered: next });
      setRegistered(data.registered || next);
      setMods(data.modules || mods);
      setErr("");
    } catch (e) {
      setErr(apiErrorMessage(e));
      load();
    } finally {
      setBusy(false);
    }
  }

  async function renameMod(name: string) {
    const to = window.prompt(`Novo nome para o módulo “${name}”?\n\nOs casos dele passam para o novo nome. Se já existir um módulo com esse nome, os dois viram um só.`, name);
    if (!to || !to.trim() || to.trim() === name) return;
    setBusy(true);
    try {
      const { data } = await api.post("/autopilot/scope/rename", { projectId, from: name, to: to.trim() });
      setMods(data.modules || mods);
      setLinks(data.links || links);
      setRegistered(data.registered || registered);
      setErr("");
    } catch (e) {
      setErr(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteMod(name: string, count: number) {
    const msg = count > 0
      ? `Excluir o módulo “${name}”?\n\nOs ${count} caso(s) dele NÃO são apagados: passam para o módulo “Geral”. O robô também passa a usar “Geral” no lugar de “${name}”.`
      : `Excluir o módulo “${name}” da lista?`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      const { data } = await api.post("/autopilot/scope/delete-module", { projectId, name });
      setMods(data.modules || mods);
      setLinks(data.links || links);
      setRegistered(data.registered || registered);
      setErr("");
    } catch (e) {
      setErr(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveLinks(next: Link[]) {
    setBusy(true);
    try {
      const { data } = await api.put("/autopilot/scope", { projectId, links: next });
      setLinks(data.links || next);
      setErr("");
    } catch (e) {
      setErr(apiErrorMessage(e));
      load();
    } finally {
      setBusy(false);
    }
  }

  const off = mods.filter((m) => !m.retest).length;
  return (
    <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60">
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold">
        Módulos para retestar <span className="font-normal text-slate-400">(marque o que entra na rodada)</span>{" "}
        <span className="ml-2 text-xs font-normal text-slate-400">
          {mods.length === 0 ? "rode o Autopilot uma vez para listar" : off === 0 ? "todos serão retestados" : `${mods.length - off} de ${mods.length} serão retestados`}
        </span>
      </summary>
      <div className="px-4 pb-4">
        <p className="text-xs text-slate-400 mb-3">Marque os módulos que devem ser testados. Os desmarcados não rodam (ex.: telas que mudam toda semana) e os testes continuam salvos. Para uma rodada curta, só dos marcados, ligue “Só os módulos marcados” em Opções da rodada. Use “só este” para testar um módulo isolado.</p>
        <div className="mb-4 rounded-lg border border-slate-800 p-3">
          <div className="text-xs font-semibold mb-1">Módulos deste sistema</div>
          <p className="text-xs text-slate-400 mb-2">
            O nome do sistema (ex.: “QA Manager”) não é módulo. Cadastre os módulos reais (ex.: Usuários, Documentos, Editais): o robô usa estes nomes nas telas, nos casos de teste que citam o módulo, nos relatórios de bug e ao enviar ao QA Manager.
          </p>
          <div className="flex gap-2 mb-2">
            <input value={newMod} onChange={(e) => setNewMod(e.target.value)} placeholder="Nome do módulo" className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-sm flex-1" onKeyDown={(e) => { if (e.key === "Enter" && newMod.trim()) { saveRegistered([...registered, newMod.trim()]); setNewMod(""); } }} />
            <button disabled={busy || !newMod.trim()} className="text-xs px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40" onClick={() => { saveRegistered([...registered, newMod.trim()]); setNewMod(""); }}>Adicionar</button>
          </div>
          {registered.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {registered.map((r) => (
                <span key={r} className="text-xs rounded-full bg-slate-800 px-2 py-1">
                  {r} <button disabled={busy} title="Renomear" className="text-slate-400 hover:text-slate-100 ml-1" onClick={() => renameMod(r)}>✎</button> <button disabled={busy} title="Remover da lista" className="text-red-300 ml-1" onClick={() => saveRegistered(registered.filter((x) => x !== r))}>×</button>
                </span>
              ))}
            </div>
          )}
        </div>
        {mods.length > 0 && (
          <div className="flex gap-2 mb-3">
            <button disabled={busy} className="text-xs px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700" onClick={() => save(mods.map((m) => ({ ...m, retest: true })))}>Marcar todos</button>
            <button disabled={busy} className="text-xs px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700" onClick={() => save(mods.map((m) => ({ ...m, retest: false })))}>Desmarcar todos</button>
          </div>
        )}
        {mods.length > 0 && (
          <label className="flex items-start gap-2 text-xs text-slate-300 mb-3 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={autoImpact} onChange={(e) => toggleAuto(e.target.checked)} />
            <span>Retestar também, nesta rodada, módulos desmarcados que podem ter sido afetados por uma mudança (a sua seleção não é alterada).</span>
          </label>
        )}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {mods.map((m) => (
            <div key={m.name} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${m.retest ? "border-slate-700" : "border-slate-800 opacity-60"}`}>
              <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                <input type="checkbox" checked={m.retest} disabled={busy} onChange={(e) => save(mods.map((x) => (x.name === m.name ? { ...x, retest: e.target.checked } : x)))} />
                <span className="flex-1 truncate">{m.name}</span>
                <span className="text-xs text-slate-500">{m.count}</span>
              </label>
              <button type="button" title="Testar só este módulo" disabled={busy} className="text-[11px] text-indigo-300 hover:text-indigo-200" onClick={() => save(mods.map((x) => ({ ...x, retest: x.name === m.name })))}>só este</button>
              <button type="button" title="Renomear" disabled={busy} className="text-xs text-slate-400 hover:text-slate-100" onClick={() => renameMod(m.name)}>✎</button>
              {m.name !== "Geral" && <button type="button" title="Excluir módulo" disabled={busy} className="text-xs text-red-300 hover:text-red-200" onClick={() => deleteMod(m.name, m.count)}>🗑</button>}
            </div>
          ))}
        </div>
        {mods.length > 1 && (
          <div className="mt-5 border-t border-slate-800 pt-4">
            <div className="text-sm font-semibold mb-1">Impacto entre módulos</div>
            <p className="text-xs text-slate-400 mb-3">
              O robô já avisa sozinho quando um módulo muda e outro divide campos ou ações com ele. Aqui você ensina ligações que ele não enxerga (ex.: mudar “Clientes” pode afetar “Pedidos”).
            </p>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <select value={from} onChange={(e) => setFrom(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-sm">
                <option value="">Se mudar…</option>
                {mods.map((m) => <option key={m.name}>{m.name}</option>)}
              </select>
              <span className="text-xs text-slate-400">pode afetar</span>
              <select value={to} onChange={(e) => setTo(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-sm">
                <option value="">…este módulo</option>
                {mods.filter((m) => m.name !== from).map((m) => <option key={m.name}>{m.name}</option>)}
              </select>
              <button
                disabled={busy || !from || !to}
                className="text-xs px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40"
                onClick={() => { saveLinks([...links, { from, to }]); setFrom(""); setTo(""); }}
              >
                Adicionar
              </button>
            </div>
            {links.length > 0 && (
              <ul className="space-y-1">
                {links.map((l) => (
                  <li key={`${l.from}→${l.to}`} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">{l.from} <span className="text-slate-500">→ pode afetar →</span> {l.to}</span>
                    <button disabled={busy} className="text-xs text-red-300 hover:underline" onClick={() => saveLinks(links.filter((x) => !(x.from === l.from && x.to === l.to)))}>remover</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {err && <p className="mt-3 text-sm text-red-400">{err}</p>}
      </div>
    </details>
  );
}
