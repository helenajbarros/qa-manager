import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";
import { looksLikeTestEnv } from "../utils/env";

interface Cfg {
  apiUrl: string;
  email: string;
  hasPassword: boolean;
  target?: { id: number; name: string } | null;
  sent: { projectId: number | null; modules: number; cases: number; cycles: number; bugs: number };
}
interface Summary {
  project: string;
  tag: string;
  modules: number;
  cases: { created: number; updated: number };
  cycle: string | null;
  executions: number;
  bugs: { created: number; existing: number };
  retest?: { against: string; number: number; fixed: { key: string; title: string }[]; still: { key: string; title: string }[]; newFail: { key: string; title: string }[]; stillPassing: number; bugsInReview: number } | null;
  warnings: string[];
}

const prodWarning = (what: string, tag: string) =>
  `Atenção: este endereço não parece de homologação. O QA Manager pode ter bugs, casos e ciclos reais do PTHI e de outros projetos.\n\nO robô só ${what} itens que ele mesmo criou (projeto próprio com a tag ${tag}) e não toca no resto.\n\nQuer continuar?`;

const input = "w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500";

/** Envia os testes, resultados e bugs da última rodada para o QA Manager e apaga só o que o robô enviou. */
export default function QaManagerCard({ projectId, tag }: { projectId: string; tag: string }) {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [runs, setRuns] = useState<any[]>([]);
  const [runId, setRunId] = useState("");
  const [progress, setProgress] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [onlyNew, setOnlyNew] = useState(true);
  const [ev, setEv] = useState<{ enabled: boolean; provider?: "r2" | "drive" | null; keepDays: number } | null>(null);
  const [mode, setMode] = useState<"auto" | "initial" | "retest">("auto");
  const [keep, setKeep] = useState({ bugs: true, cycles: true, cases: false }); // marcado = será apagado
  useEffect(() => {
    api.get("/autopilot", { params: { projectId } }).then((r) => setRuns((r.data || []).filter((x: any) => x.status === "COMPLETED" && x.totalTests > 0))).catch(() => {});
  }, [projectId]);
  useEffect(() => { api.get("/autopilot/evidence/status").then((r) => setEv(r.data)).catch(() => {}); }, []);
  const [apiUrl, setApiUrl] = useState("https://qa-manager-api.onrender.com");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [qmProjects, setQmProjects] = useState<{ id: number; name: string }[] | null>(null);

  async function load() {
    if (!projectId) return;
    try {
      const { data } = await api.get("/autopilot/qa-manager", { params: { projectId } });
      setCfg(data || null);
      if (data) {
        setApiUrl(data.apiUrl);
        setEmail(data.email);
      }
    } catch {
      setCfg(null);
    }
  }
  useEffect(() => {
    setSummary(null);
    setMsg(null);
    setPassword("");
    load();
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      setMsg({ ok: false, text: apiErrorMessage(err) });
    } finally {
      setBusy("");
    }
  }

  const save = () =>
    run("save", async () => {
      await api.post("/autopilot/qa-manager", { projectId, apiUrl, email, password });
      setPassword("");
      await load();
      setMsg({ ok: true, text: "Salvo. A senha fica criptografada." });
    });
  const test = () =>
    run("test", async () => {
      await api.post("/autopilot/qa-manager/test", { projectId });
      setMsg({ ok: true, text: "Conexão ok: o QA Manager aceitou o login." });
    });
  const loadProjects = () =>
    run("projects", async () => {
      const { data } = await api.get("/autopilot/qa-manager/projects", { params: { projectId } });
      setQmProjects(data);
      if (!data.length) setMsg({ ok: false, text: "Não encontrei projetos no QA Manager." });
    });
  const chooseTarget = (id: string) =>
    run("target", async () => {
      const p = qmProjects?.find((x) => String(x.id) === id);
      await api.put("/autopilot/qa-manager/target", { projectId, target: p ? { id: p.id, name: p.name } : null });
      await load();
      setMsg({ ok: true, text: p ? `Destino: o projeto “${p.name}” que já existe no QA Manager. O robô só mexe no que ele mesmo enviou (tag ${tag}).` : "Voltou a criar um projeto próprio do robô." });
    });
  const send = () => {
    if (!looksLikeTestEnv(apiUrl) && !window.confirm(prodWarning("cria e atualiza", tag))) return;
    return run("send", async () => {
      await api.post("/autopilot/qa-manager/send", { projectId, tag, runId: runId || undefined, onlyNew, mode });
      await watchSend();
    });
  };
  /** O envio roda no servidor: pode sair da aba que ele continua. Aqui só acompanhamos. */
  const watchSend = async () => {
    let tick = 0;
    for (;;) {
      const { data } = await api.get("/autopilot/qa-manager/send/status", { params: { projectId } });
      if (!data) return;
      if (data.status === "RUNNING") { setProgress(data.step); if (++tick % 3 === 0) load(); await new Promise((r) => setTimeout(r, 2000)); continue; }
      setProgress("");
      if (data.status === "FAILED") throw new Error(data.error || "O envio falhou.");
      if (data.summary) setSummary(data.summary);
      await load();
      return;
    }
  };
  useEffect(() => {
    api.get("/autopilot/qa-manager/send/status", { params: { projectId } }).then((r) => {
      if (r.data?.status === "RUNNING") { setIsOpen(true); run("send", watchSend); }
      else if (r.data?.status === "DONE" && r.data.summary) { setSummary(r.data.summary); setIsOpen(true); }
      else if (r.data?.status === "FAILED") { setIsOpen(true); setMsg({ ok: false, text: `O último envio falhou: ${r.data.error || "erro desconhecido"}` }); }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  const dedupe = () => {
    if (!looksLikeTestEnv(apiUrl) && !window.confirm(prodWarning("apaga", tag))) return;
    return run("dedupe", async () => {
      const pre = (await api.post("/autopilot/qa-manager/dedupe", { projectId, tag, apply: false })).data;
      if (!pre.remove) { setMsg({ ok: true, text: `Nenhum duplicado: ${pre.total} caso(s) com a tag ${tag}, todos diferentes.` }); return; }
      const ok = window.confirm(`Achei ${pre.total} caso(s) com a tag ${tag}, mas só ${pre.keep} diferentes (mesmo título e módulo).\n\nVou manter ${pre.keep} e APAGAR ${pre.remove} duplicado(s). Isso pode apagar junto execuções ligadas a eles.\n\nExemplos:\n- ${pre.sample.join("\n- ")}\n\nContinuar?`);
      if (!ok) return;
      const r = (await api.post("/autopilot/qa-manager/dedupe", { projectId, tag, apply: true })).data;
      await load();
      setMsg({ ok: !r.failed.length, text: `Apagados ${r.deleted} duplicado(s); ficaram ${r.keep}.${r.failed.length ? " Falhou: " + r.failed.slice(0, 3).join("; ") : ""}` });
    });
  };
  const dedupeBugs = () => {
    if (!looksLikeTestEnv(apiUrl) && !window.confirm(prodWarning("apaga", tag))) return;
    return run("dedupeBugs", async () => {
      const pre = (await api.post("/autopilot/qa-manager/dedupe-bugs", { projectId, tag, apply: false })).data;
      if (!pre.remove) { setMsg({ ok: true, text: `Nenhum bug repetido: ${pre.total} bug(s) com a tag ${tag}, todos diferentes.` }); return; }
      const ok = window.confirm(`Achei ${pre.total} bug(s) com a tag ${tag}, mas só ${pre.keep} diferentes (mesmo título).\n\nVou manter ${pre.keep} e APAGAR ${pre.remove} repetido(s).\n\nExemplos:\n- ${pre.sample.join("\n- ")}\n\nContinuar?`);
      if (!ok) return;
      const r = (await api.post("/autopilot/qa-manager/dedupe-bugs", { projectId, tag, apply: true })).data;
      await load();
      setMsg({ ok: !r.failed.length, text: `Apagados ${r.deleted} bug(s) repetido(s); ficaram ${r.keep}.${r.failed.length ? " Falhou: " + r.failed.slice(0, 3).join("; ") : ""}` });
    });
  };
  const clean = () => {
    if (!window.confirm(`Apagar no QA Manager: ${[keep.bugs && "bugs", keep.cycles && "ciclos", keep.cases && "casos de teste e módulos"].filter(Boolean).join(", ") || "nada"} que o robô enviou (tag ${tag})? O que a equipe criou lá não é tocado.`)) return;
    if (!looksLikeTestEnv(apiUrl) && !window.confirm(prodWarning("apaga", tag))) return;
    return run("clean", async () => {
      const { data } = await api.post("/autopilot/qa-manager/clean", { projectId, bugs: keep.bugs, cycles: keep.cycles, cases: keep.cases });
      const d = data.deleted;
      setSummary(null);
      await load();
      setMsg({
        ok: !data.failed.length,
        text: `Apagado: ${d.bugs} bug(s), ${d.cycles} ciclo(s), ${d.cases} caso(s), ${d.modules} módulo(s)${d.project ? " e o projeto" : ""}.${data.failed.length ? " Não consegui apagar: " + data.failed.slice(0, 3).join("; ") : ""}`,
      });
    });
  };

  const sent = cfg?.sent;
  return (
    <details open={isOpen} onToggle={(e) => setIsOpen((e.target as HTMLDetailsElement).open)} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6">
      <summary className="cursor-pointer text-sm font-medium">
        Enviar ao QA Manager
        {busy === "send" && <span className="text-indigo-300 text-xs ml-2">⏳ enviando… {progress}</span>}
        {sent?.projectId || sent?.cases || cfg ? <span className="text-emerald-400 text-xs ml-2">● {sent?.cases ?? 0} caso(s), {sent?.bugs ?? 0} bug(s) lá</span> : <span className="text-slate-500 text-xs ml-2">não configurado</span>}
      </summary>
      <div className="mt-4 space-y-3 text-sm">
        <p className="text-xs text-slate-400">
          Cria no QA Manager um projeto só do robô (com a tag <b className="text-slate-200">{tag}</b>), os casos de teste, um ciclo com o resultado de cada um e os bugs com a causa provável. Você revisa a rodada e envia quando quiser.
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs text-slate-400">Endereço da API<input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className={input + " mt-1"} placeholder="https://qa-manager-api.onrender.com" /></label>
          <label className="text-xs text-slate-400">E-mail<input value={email} onChange={(e) => setEmail(e.target.value)} className={input + " mt-1"} autoComplete="off" /></label>
          <label className="text-xs text-slate-400">Senha<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={input + " mt-1"} autoComplete="new-password" placeholder={cfg?.hasPassword ? "•••••••• (mantida)" : ""} /></label>
        </div>
        <div className="rounded-lg border border-slate-800 p-3 space-y-2">
          <div className="text-xs font-semibold">Para onde enviar</div>
          <div className="text-xs text-slate-400">
            Hoje: {cfg?.target ? <>o projeto <b className="text-slate-200">{cfg.target.name}</b> (já existe no QA Manager)</> : <>um projeto novo só do robô (tag {tag})</>}.
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <button onClick={loadProjects} disabled={!!busy || !cfg} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-3 py-1.5 rounded-lg text-xs">{busy === "projects" ? "Buscando…" : "Escolher um projeto que já existe (ex.: PTHI)"}</button>
            {qmProjects && (
              <select value={cfg?.target?.id ? String(cfg.target.id) : ""} onChange={(e) => chooseTarget(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs">
                <option value="">Criar um projeto próprio do robô</option>
                {qmProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={save} disabled={!!busy || !apiUrl || !email || (!password && !cfg?.hasPassword)} className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-100 px-4 py-2 rounded-lg text-xs">{busy === "save" ? "Salvando…" : "Salvar"}</button>
          <button onClick={test} disabled={!!busy || !cfg} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-4 py-2 rounded-lg text-xs">{busy === "test" ? "Testando…" : "Testar conexão"}</button>
          <select value={runId} onChange={(e) => setRunId(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-100 max-w-[22rem]" title="Qual rodada enviar">
            <option value="">Última rodada concluída</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {new Date(r.createdAt).toLocaleString("pt-BR")} — {r.passed ?? 0} passaram / {r.failed ?? 0} falharam de {r.totalTests}
              </option>
            ))}
          </select>
          <select value={mode} onChange={(e) => setMode(e.target.value as any)} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-100" title="Rodada inicial cria os casos e bugs; reteste compara com a rodada anterior dos mesmos casos">
            <option value="auto">Tipo: automático (reteste se já rodou antes)</option>
            <option value="initial">Tipo: rodada inicial</option>
            <option value="retest">Tipo: reteste da rodada anterior</option>
          </select>
          <label className="flex items-center gap-1 text-xs text-slate-300" title="Casos que já estão no QA Manager não são alterados; só os novos são criados">
            <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />só casos novos
          </label>
          <button onClick={send} disabled={!!busy || !cfg} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-xs font-medium">{busy === "send" ? `Enviando… ${progress}` : "Enviar ao QA Manager"}</button>
          <span className="flex flex-wrap items-center gap-3 text-xs text-slate-300 w-full order-last">
            Ao apagar, remover:
            {([["bugs", "bugs"], ["cycles", "ciclos"], ["cases", "casos de teste e módulos"]] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={keep[k]} onChange={(e) => setKeep({ ...keep, [k]: e.target.checked })} />{label}</label>
            ))}
            <span className="text-slate-500">(o que ficar desmarcado continua no QA Manager)</span>
          </span>
          <button onClick={() => run("knowledge", async () => { const { data } = await api.post("/autopilot/qa-manager/knowledge", { projectId }); setMsg({ ok: true, text: `Entendimento enviado (${data.titles.length} texto(s)). O chat de ajuda do QA Manager já responde sobre o que o robô aprendeu.` }); })} disabled={!!busy || !cfg} title="Envia regras, campos, telas públicas e casos que o robô aprendeu, para o chat de ajuda do QA Manager responder sobre este projeto. Reenviar substitui o anterior." className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-4 py-2 rounded-lg text-xs">{busy === "knowledge" ? "Enviando…" : "Enviar entendimento ao QA Manager"}</button>
          <button onClick={dedupe} disabled={!!busy || !cfg} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-4 py-2 rounded-lg text-xs">{busy === "dedupe" ? "Conferindo…" : "Apagar duplicados do robô"}</button>
          <button onClick={dedupeBugs} disabled={!!busy || !cfg} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-4 py-2 rounded-lg text-xs">{busy === "dedupeBugs" ? "Conferindo…" : "Apagar bugs duplicados do robô"}</button>
          <button onClick={clean} disabled={!!busy || !(sent?.projectId || sent?.cases || sent?.bugs || sent?.cycles || sent?.modules)} className="bg-red-500/10 hover:bg-red-500/20 text-red-300 border border-red-500/30 disabled:opacity-40 px-4 py-2 rounded-lg text-xs">{busy === "clean" ? "Apagando…" : "Apagar o que o robô enviou"}</button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span>Evidências por link: <b className={ev?.enabled ? "text-emerald-300" : "text-slate-400"}>{ev?.enabled ? `ligado (${ev.provider === "drive" ? "Google Drive" : "Cloudflare R2"})` : "desligado (arquivos só locais)"}</b></span>
          <button onClick={() => run("evtest", async () => { const { data } = await api.post("/autopilot/evidence/test"); setMsg({ ok: !!data.ok, text: data.message }); })} disabled={!!busy} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-3 py-1.5 rounded-lg">{busy === "evtest" ? "Testando…" : "Testar armazenamento"}</button>
          {ev?.enabled && <button onClick={() => run("evclean", async () => { const { data } = await api.post("/autopilot/evidence/cleanup", { projectId }); setMsg({ ok: true, text: `Limpeza: ${data.bugsCleaned} bug(s) limpo(s), ${data.filesDeleted} arquivo(s) apagado(s); ${data.waiting} fechado(s) aguardando os ${ev.keepDays} dias.` }); })} disabled={!!busy || !cfg} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-3 py-1.5 rounded-lg">{busy === "evclean" ? "Limpando…" : "Limpar evidências antigas"}</button>}
          <span className="text-slate-500">Bug fechado há mais de {ev?.keepDays ?? 5} dias perde o print; se reabrir antes, a contagem zera.</span>
        </div>
        {msg && <div className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</div>}
        {summary && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-300 space-y-1">
            <div>Projeto no QA Manager: <b>{summary.project}</b></div>
            <div>{summary.modules} módulo(s) novo(s) · casos: {summary.cases.created} criado(s), {summary.cases.updated} atualizado(s) · ciclo <b>{summary.cycle}</b> com {summary.executions} resultado(s) · bugs: {summary.bugs.created} novo(s), {summary.bugs.existing} já enviado(s)</div>
            {summary.retest && (
              <div className="mt-2 rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2">
                <div className="font-medium text-indigo-200">Reteste #{summary.retest.number} — comparado com a rodada de {summary.retest.against}</div>
                <div className="flex flex-wrap gap-3">
                  <span className="text-emerald-300">✅ {summary.retest.fixed.length} passaram agora{summary.retest.bugsInReview ? ` (${summary.retest.bugsInReview} bug(s) em revisão no QA Manager)` : ""}</span>
                  <span className="text-red-300">❌ {summary.retest.still.length} continuam falhando</span>
                  <span className="text-amber-300">🆕 {summary.retest.newFail.length} falha(s) nova(s)</span>
                  <span className="text-slate-400">✔ {summary.retest.stillPassing} seguem passando</span>
                </div>
                {([["fixed", "Passaram agora — o QA valida e fecha", "text-emerald-300"], ["still", "Continuam sem resolver", "text-red-300"], ["newFail", "Falhas novas", "text-amber-300"]] as const).map(([k, label, color]) => summary.retest![k].length > 0 && (
                  <details key={k}>
                    <summary className={`cursor-pointer ${color}`}>{label} ({summary.retest![k].length})</summary>
                    <ul className="list-disc pl-5 mt-1 text-slate-300">{summary.retest![k].slice(0, 40).map((t) => <li key={t.key}>{t.title}</li>)}{summary.retest![k].length > 40 && <li>… e mais {summary.retest![k].length - 40}</li>}</ul>
                  </details>
                ))}
              </div>
            )}
            {summary.warnings.map((w, i) => <div key={i} className="text-amber-300">⚠ {w}</div>)}
          </div>
        )}
      </div>
    </details>
  );
}
