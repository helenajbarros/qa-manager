import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

type Status = { isAdmin?: boolean; enabled?: boolean; configured: boolean; source: string | null; last4: string | null; model: string; defaultModel: string; editable: boolean };

/** Chave da IA: fica criptografada só no computador/servidor local (nunca no zip). */
export default function AIKeyCard() {
  const [st, setSt] = useState<Status | null>(null);
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.get("/settings/ai").then((r) => { setSt(r.data); setModel(r.data.model || ""); }).catch((e) => setMsg({ ok: false, text: apiErrorMessage(e) }));
  useEffect(() => { load(); }, []);

  const run = async (fn: () => Promise<any>, okText?: string) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setMsg({ ok: r?.data?.ok !== false, text: r?.data?.message || okText || "Pronto." }); await load(); } catch (e) { setMsg({ ok: false, text: apiErrorMessage(e) }); }
    setBusy(false);
  };

  if (!st) return <p className="text-sm text-slate-400">Carregando…</p>;
  if (st.isAdmin === false) return <p className="text-sm text-slate-400">Só administradores configuram a chave, os limites e veem o uso da IA. Estado atual: {st.configured ? "IA ligada." : "IA desligada (o robô usa só as regras)."}</p>;
  const box = "bg-slate-900 border border-slate-800 rounded-xl p-4";
  const input = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100";
  return (
    <div className="space-y-4 max-w-2xl">
      <div className={box}>
        <h2 className="font-medium mb-1">Chave da IA</h2>
        <p className="text-xs text-slate-400 mb-3">Crie a chave em platform.claude.com/settings/keys. Ela é guardada criptografada neste computador e não vai no zip do projeto.</p>
        <p className="text-sm mb-3">
          Estado: {st.configured && st.enabled === false ? <span className="text-amber-300">DESLIGADA por você (a chave …{st.last4} continua guardada) — o robô usa só as regras</span> : st.configured ? <span className="text-emerald-300">ligada (final …{st.last4}, via {st.source})</span> : <span className="text-amber-300">desligada — o robô usa só as regras</span>}
        </p>
        {!st.editable && <p className="text-xs text-slate-400 mb-3">A chave vem do arquivo .env. Para trocar, edite o .env e reinicie.</p>}
        {st.editable && (
          <>
            <label className="block text-xs text-slate-400 mb-1">Chave (começa com sk-ant-)</label>
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={st.configured ? "•••• salva (cole outra para trocar)" : "sk-ant-…"} className={input} />
            <label className="block text-xs text-slate-400 mt-3 mb-1">Modelo (opcional — vazio usa {st.defaultModel}; claude-haiku-5-5 gasta menos)</label>
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={st.defaultModel} className={input} />
            <div className="flex flex-wrap gap-2 mt-4">
              <button disabled={busy || (!key && model === st.model)} onClick={() => run(async () => { const r = await api.put("/settings/ai", { apiKey: key || undefined, model }); setKey(""); return r; }, "Salvo.")} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm">Salvar</button>
              <button disabled={busy || !st.configured} onClick={() => run(() => api.post("/settings/ai/test"))} className="border border-slate-700 hover:bg-slate-800 disabled:opacity-50 px-4 py-2 rounded-lg text-sm">Testar</button>
              {st.configured && <button disabled={busy} onClick={() => run(() => api.put("/settings/ai/enabled", { enabled: st.enabled === false }), st.enabled === false ? "IA ligada." : "IA desligada: o robô segue só com as regras. A chave continua guardada.")} className={`px-4 py-2 rounded-lg text-sm border ${st.enabled === false ? "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10" : "border-amber-500/40 text-amber-300 hover:bg-amber-500/10"}`}>{st.enabled === false ? "Ligar IA" : "Desligar IA"}</button>}
              {st.configured && <button disabled={busy} onClick={() => run(() => api.delete("/settings/ai"), "Chave removida.")} className="border border-red-500/40 text-red-300 hover:bg-red-500/10 px-4 py-2 rounded-lg text-sm">Remover chave</button>}
            </div>
          </>
        )}
        {msg && <p className={`mt-3 text-sm ${msg.ok ? "text-emerald-300" : "text-red-400"}`}>{msg.text}</p>}
      </div>
      <UsagePanel />
    </div>
  );
}

type UsageData = { limits: { dailyPerUser: number; dailyTotal: number }; today: string; days: { date: string; users: { userId: string; name: string; calls: number; inTok: number; outTok: number }[] }[] };

type Spend = { billing: { priceIn: number; priceOut: number; credit: number; since: string }; byDay: Record<string, number>; total: number; sinceCredit: number; remaining: number | null };
const usd = (v: number) => `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Gasto estimado (tokens × preço) e saldo restante, se você informar o crédito. */
function SpendPanel() {
  const [sp, setSp] = useState<Spend | null>(null);
  const [pin, setPin] = useState(""); const [pout, setPout] = useState(""); const [cr, setCr] = useState(""); const [since, setSince] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => api.get("/settings/ai/spend").then((r) => { const d: Spend = r.data; setSp(d); setPin(String(d.billing.priceIn)); setPout(String(d.billing.priceOut)); setCr(d.billing.credit ? String(d.billing.credit) : ""); setSince(d.billing.since); }).catch((e) => setMsg(apiErrorMessage(e)));
  useEffect(() => { load(); }, []);
  const save = async () => {
    setMsg("");
    try { await api.put("/settings/ai/billing", { priceIn: Number(pin), priceOut: Number(pout), credit: Number(cr || 0), since: cr ? since || new Date().toISOString().slice(0, 10) : since }); setMsg("Salvo."); await load(); } catch (e) { setMsg(apiErrorMessage(e)); }
  };
  if (!sp) return null;
  const input = "w-28 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100";
  const last7 = Object.entries(sp.byDay).sort().slice(-7).reduce((a, [, v]) => a + v, 0);
  const pct = sp.remaining !== null && sp.billing.credit ? Math.round((sp.remaining / sp.billing.credit) * 100) : null;
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
      <h2 className="font-medium mb-1">Gasto estimado e crédito</h2>
      <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm mb-2">
        <span>Últimos 7 dias: <b>{usd(last7)}</b></span>
        <span>Últimos 35 dias: <b>{usd(sp.total)}</b></span>
        {sp.remaining !== null && <span>Gasto desde {new Date(sp.billing.since + "T12:00:00").toLocaleDateString("pt-BR")}: <b>{usd(sp.sinceCredit)}</b> · Sobra aprox.: <b className={pct !== null && pct < 20 ? "text-red-400" : "text-emerald-400"}>{usd(sp.remaining)}{pct !== null ? ` (${pct}%)` : ""}</b></span>}
      </div>
      <p className="text-xs text-slate-400 mb-3">É uma estimativa (tokens × preço). O saldo real fica em Billing no console da Anthropic — a API não permite consultar o saldo daqui. Confira o preço do seu modelo e ajuste abaixo.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-400">Preço entrada (US$/milhão tokens)<input value={pin} onChange={(e) => setPin(e.target.value)} className={`${input} block mt-1`} inputMode="decimal" /></label>
        <label className="text-xs text-slate-400">Preço saída (US$/milhão tokens)<input value={pout} onChange={(e) => setPout(e.target.value)} className={`${input} block mt-1`} inputMode="decimal" /></label>
        <label className="text-xs text-slate-400">Crédito que você tem (US$)<input value={cr} onChange={(e) => setCr(e.target.value)} className={`${input} block mt-1`} inputMode="decimal" placeholder="ex.: 10" /></label>
        <label className="text-xs text-slate-400">Contar desde<input type="date" value={since} onChange={(e) => setSince(e.target.value)} className={`${input} block mt-1 w-40`} /></label>
        <button onClick={save} className="bg-indigo-500 hover:bg-indigo-400 text-white px-4 py-2 rounded-lg text-sm">Salvar</button>
      </div>
      {msg && <p className="mt-2 text-sm text-slate-300">{msg}</p>}
    </div>
  );
}

/** Uso da IA dos últimos 7 dias por pessoa e limites diários (0 = sem limite). */
function UsagePanel() {
  const [u, setU] = useState<UsageData | null>(null);
  const [per, setPer] = useState("");
  const [tot, setTot] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => api.get("/settings/ai/usage").then((r) => { setU(r.data); setPer(String(r.data.limits.dailyPerUser)); setTot(String(r.data.limits.dailyTotal)); }).catch((e) => setMsg(apiErrorMessage(e)));
  useEffect(() => { load(); }, []);
  const save = async () => {
    setMsg("");
    try { await api.put("/settings/ai/limits", { dailyPerUser: Number(per), dailyTotal: Number(tot) }); setMsg("Limites salvos."); await load(); } catch (e) { setMsg(apiErrorMessage(e)); }
  };
  const box = "bg-slate-900 border border-slate-800 rounded-xl p-4";
  const input = "w-28 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100";
  if (!u) return msg ? <p className="text-sm text-red-400">{msg}</p> : null;
  const todayUsers = u.days.find((d) => d.date === u.today)?.users || [];
  const todayTotal = todayUsers.reduce((a, x) => a + x.calls, 0);
  return (
    <>
      <SpendPanel />
      <div className={box}>
        <h2 className="font-medium mb-1">Limites diários de chamadas da IA</h2>
        <p className="text-xs text-slate-400 mb-3">Passou do limite, o robô segue só com as regras (sem IA) até o dia seguinte. 0 = sem limite. Hoje: {todayTotal} chamada(s) no total.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-400">Por pessoa<input value={per} onChange={(e) => setPer(e.target.value)} className={`${input} block mt-1`} inputMode="numeric" /></label>
          <label className="text-xs text-slate-400">Total do sistema<input value={tot} onChange={(e) => setTot(e.target.value)} className={`${input} block mt-1`} inputMode="numeric" /></label>
          <button onClick={save} className="bg-indigo-500 hover:bg-indigo-400 text-white px-4 py-2 rounded-lg text-sm">Salvar limites</button>
        </div>
        {msg && <p className="mt-2 text-sm text-slate-300">{msg}</p>}
      </div>
      <div className={box}>
        <h2 className="font-medium mb-2">Quem usou a IA (últimos 7 dias)</h2>
        {!u.days.length && <p className="text-sm text-slate-400">Ninguém usou ainda.</p>}
        {u.days.map((d) => (
          <div key={d.date} className="mb-3">
            <div className="text-xs text-slate-400 mb-1">{new Date(d.date + "T12:00:00").toLocaleDateString("pt-BR")}</div>
            <table className="w-full text-xs text-left">
              <thead className="text-slate-500"><tr><th className="py-1">Pessoa</th><th>Chamadas</th><th>Tokens de entrada</th><th>Tokens de saída</th></tr></thead>
              <tbody>{d.users.map((x) => <tr key={x.userId} className="border-t border-slate-800"><td className="py-1 text-slate-200">{x.name}</td><td>{x.calls}</td><td>{x.inTok.toLocaleString("pt-BR")}</td><td>{x.outTok.toLocaleString("pt-BR")}</td></tr>)}</tbody>
            </table>
          </div>
        ))}
        <p className="text-xs text-slate-500">O custo real aparece em Usage no console da Anthropic; aqui você vê quem gerou cada chamada.</p>
      </div>
    </>
  );
}
