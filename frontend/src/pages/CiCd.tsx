import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import ProjectSelect, { useProject } from "../components/ProjectSelect";

const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3333";

interface Run {
  id: string;
  trigger: "agendado" | "webhook";
  status: string;
  phase: string | null;
  createdAt: string;
  finishedAt: string | null;
  durationSec: number | null;
  totalTests: number;
  passed: number;
  failed: number;
  errorMessage: string | null;
  log: string[];
  bugs: { id: string; title: string; severity: string; status: string }[];
}
interface Auto {
  schedule: { enabled: boolean; frequency: string; hour: number; weekday: number; lastRunAt: string | null; webhookToken: string };
  runs: Run[];
}

const FREQ: Record<string, string> = { hourly: "a cada hora", daily: "todo dia", weekly: "toda semana" };
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const TRIGGER: Record<string, string> = { agendado: "Horário", webhook: "Link (CI/deploy)" };
const STATUS: Record<string, { text: string; cls: string }> = {
  RUNNING: { text: "Rodando…", cls: "text-sky-300" },
  COMPLETED: { text: "Concluída", cls: "text-emerald-300" },
  FAILED: { text: "Falhou ao rodar", cls: "text-red-300" },
  CANCELLED: { text: "Cancelada", cls: "text-slate-400" },
};

function githubYaml() {
  return `# .github/workflows/autopilot.yml
# Dispara o QA Autopilot a cada push na branch main e todo dia às 11:00 UTC (08:00 em Brasília).
# O endereço do link fica em Settings → Secrets and variables → Actions → New repository secret
# com o nome AUTOPILOT_WEBHOOK (NÃO escreva o link direto no arquivo).
name: QA Autopilot
on:
  push:
    branches: [main]
  schedule:
    - cron: "0 11 * * *"
  workflow_dispatch:
jobs:
  disparar:
    runs-on: ubuntu-latest
    steps:
      - name: Disparar rodada do QA Autopilot
        run: curl -fsS -X POST "\${{ secrets.AUTOPILOT_WEBHOOK }}"
`;
}
function gitlabYaml() {
  return `# .gitlab-ci.yml
# Dispara o QA Autopilot a cada push na branch main.
# O endereço do link fica em Settings → CI/CD → Variables, com o nome AUTOPILOT_WEBHOOK
# (marque "Masked"; NÃO escreva o link direto no arquivo).
stages: [qualidade]
autopilot:
  stage: qualidade
  image: curlimages/curl:latest
  rules:
    - if: $CI_COMMIT_BRANCH == "main"
  script:
    - curl -fsS -X POST "$AUTOPILOT_WEBHOOK"
`;
}

function Copy({ text, label = "Copiar" }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="text-xs px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700"
      onClick={() => navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}
    >
      {ok ? "Copiado ✓" : label}
    </button>
  );
}

export default function CiCd() {
  const { projects, projectId, setProjectId } = useProject();
  const [data, setData] = useState<Auto | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<"github" | "gitlab">("github");
  const [showLink, setShowLink] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      const r = await api.get("/autopilot/automation", { params: { projectId } });
      setData(r.data);
      setErr("");
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Não consegui carregar as execuções.");
    }
  }, [projectId]);

  useEffect(() => { setData(null); load(); }, [load]);
  // enquanto houver rodada em andamento, atualiza sozinho
  useEffect(() => {
    if (!data?.runs.some((r) => r.status === "RUNNING")) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [data, load]);

  const hookUrl = data ? `${API_URL}/hooks/autopilot/${data.schedule.webhookToken}` : "";
  const masked = hookUrl.replace(/\/hooks\/autopilot\/.+$/, "/hooks/autopilot/••••••••••••");
  const isLocal = /localhost|127\.0\.0\.1/.test(API_URL);
  const s = data?.schedule;

  async function saveSchedule(patch: Record<string, unknown>) {
    try {
      await api.put("/autopilot/schedule", { projectId, ...patch });
      await load();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Não consegui salvar o agendamento.");
    }
  }

  async function newLink() {
    if (!confirm("Gerar um link novo? O link antigo para de funcionar, e você precisa atualizar o segredo no GitHub/GitLab.")) return;
    await api.put("/autopilot/schedule", { projectId, rotateToken: true });
    load();
  }

  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-semibold mb-1">CI/CD</h1>
      <p className="text-sm text-slate-400 mb-5">Rodar o robô sozinho (por horário ou quando o time publica uma versão) e acompanhar o que aconteceu.</p>

      <div className="mb-5"><ProjectSelect projects={projects} value={projectId} onChange={setProjectId} /></div>

      <details className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-5">
        <summary className="cursor-pointer text-sm font-medium">O que é CI/CD? (em palavras simples)</summary>
        <div className="mt-3 text-sm text-slate-300 space-y-2">
          <p><b>CI/CD</b> é a "esteira" do time de desenvolvimento: toda vez que alguém envia código novo, uma sequência automática roda (monta o sistema, publica, testa). O objetivo é descobrir problema cedo, sem ninguém precisar lembrar de clicar.</p>
          <p>Aqui o QA Autopilot entra como <b>um passo dessa esteira</b>: quando o time publica uma versão, a esteira "chama um link" e o robô roda os testes sozinho. O resultado aparece nesta tela e em Bugs.</p>
          <p>Você tem <b>duas formas</b> de disparar: por <b>horário</b> (ex.: todo dia às 08:00) ou pelo <b>link</b> (a esteira do time chama o link quando publica). As duas ficam registradas na lista de execuções abaixo.</p>
          <p className="text-amber-200/90">Importante: o link só <b>dispara</b> a rodada e responde "ok". A esteira não espera o fim dos testes e não fica "vermelha" por causa deles. O resultado de verdade está em <b>Execuções automáticas</b>, aqui embaixo.</p>
        </div>
      </details>

      {err && <div className="text-sm text-red-300 mb-4">{err}</div>}

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-5">
        <h2 className="text-base font-medium mb-3">1. Conexão</h2>
        {!s ? <div className="text-sm text-slate-500">Carregando…</div> : (
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-slate-400 mb-1">Por horário</div>
              <div>
                {s.enabled
                  ? <span className="text-emerald-300">● ligado — {FREQ[s.frequency]}{s.frequency === "weekly" ? ` (${DIAS[s.weekday]})` : ""}{s.frequency !== "hourly" ? ` às ${String(s.hour).padStart(2, "0")}:00` : ""}</span>
                  : <span className="text-slate-400">desligado</span>}
                <span className="text-slate-500"> · última rodada agendada: {s.lastRunAt ? new Date(s.lastRunAt).toLocaleString("pt-BR") : "nenhuma ainda"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 mt-2">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={s.enabled} onChange={(e) => saveSchedule({ enabled: e.target.checked })} />
                  Agendar
                </label>
                <select value={s.frequency} onChange={(e) => saveSchedule({ frequency: e.target.value })} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5">
                  <option value="hourly">a cada hora</option>
                  <option value="daily">todo dia</option>
                  <option value="weekly">toda semana</option>
                </select>
                {s.frequency === "weekly" && (
                  <select value={s.weekday} onChange={(e) => saveSchedule({ weekday: Number(e.target.value) })} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5">
                    {DIAS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                  </select>
                )}
                {s.frequency !== "hourly" && (
                  <label className="flex items-center gap-2">
                    às
                    <select value={s.hour} onChange={(e) => saveSchedule({ hour: Number(e.target.value) })} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5">
                      {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-1">O horário é o do servidor onde o Autopilot roda. Ao ligar, conta a partir de agora (não dispara na hora só porque o horário de hoje já passou).</div>
            </div>
            <div>
              <div className="text-slate-400 mb-1">Por link (deploy / CI)</div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs break-all">{showLink ? hookUrl : masked}</code>
                <button className="text-xs px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700" onClick={() => setShowLink((v) => !v)}>{showLink ? "Ocultar" : "Mostrar"}</button>
                <Copy text={hookUrl} />
                <button className="text-xs px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700" onClick={newLink}>Gerar link novo</button>
              </div>
              <div className="text-xs text-slate-500 mt-1">Quem tiver esse link consegue disparar uma rodada: trate como segredo (não cole em chat, e-mail nem no código).</div>
              {isLocal && (
                <div className="text-xs text-amber-200/90 mt-2 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">
                  Este link usa <b>localhost</b>, que só funciona no seu computador. O GitHub/GitLab (na internet) <b>não consegue</b> chamar localhost. Para a esteira do time usar, o Autopilot precisa estar publicado num servidor com endereço acessível (ou um runner do GitHub/GitLab rodando na mesma máquina). O disparo <b>por horário</b> funciona normalmente, pois não depende disso.
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-5">
        <h2 className="text-base font-medium mb-1">2. Modelo da esteira</h2>
        <p className="text-xs text-slate-500 mb-3">Entregue ao time. Ainda não sei onde o time vai rodar, então estão os dois. O link vai como <b>segredo</b> (variável <code>AUTOPILOT_WEBHOOK</code>), nunca dentro do arquivo.</p>
        <div className="flex gap-1 mb-2">
          {(["github", "gitlab"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`text-sm px-3 py-1.5 rounded-lg ${tab === t ? "bg-indigo-500/20 text-indigo-200" : "text-slate-400 hover:bg-slate-800"}`}>
              {t === "github" ? "GitHub Actions" : "GitLab CI"}
            </button>
          ))}
          <div className="ml-auto"><Copy text={tab === "github" ? githubYaml() : gitlabYaml()} label="Copiar modelo" /></div>
        </div>
        <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs overflow-x-auto whitespace-pre">{tab === "github" ? githubYaml() : gitlabYaml()}</pre>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-8">
        <div className="flex items-center mb-3">
          <h2 className="text-base font-medium">3. Execuções automáticas</h2>
          <button className="ml-auto text-xs px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700" onClick={load}>Atualizar</button>
        </div>
        {data && data.runs.length === 0 && (
          <div className="text-sm text-slate-500">Nenhuma execução automática ainda. Quando o horário chegar, ou quando a esteira chamar o link, ela aparece aqui com o log.</div>
        )}
        {data && data.runs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr><th className="py-2 pr-3">Quando</th><th className="pr-3">Origem</th><th className="pr-3">Situação</th><th className="pr-3">Testes</th><th className="pr-3">Duração</th><th></th></tr>
              </thead>
              <tbody>
                {data.runs.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="border-t border-slate-800">
                      <td className="py-2 pr-3 whitespace-nowrap">{new Date(r.createdAt).toLocaleString("pt-BR")}</td>
                      <td className="pr-3">{TRIGGER[r.trigger]}</td>
                      <td className={`pr-3 ${STATUS[r.status]?.cls || ""}`}>{STATUS[r.status]?.text || r.status}</td>
                      <td className="pr-3">{r.status === "RUNNING" ? "…" : <>{r.passed} ok{r.failed ? <span className="text-red-300"> · {r.failed} falhou</span> : null} <span className="text-slate-500">/ {r.totalTests}</span></>}</td>
                      <td className="pr-3">{r.durationSec != null ? `${r.durationSec}s` : "—"}</td>
                      <td className="text-right"><button className="text-xs underline text-indigo-300" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Fechar log" : "Ver log"}</button></td>
                    </tr>
                    {open === r.id && (
                      <tr>
                        <td colSpan={6} className="pb-3">
                          <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs whitespace-pre-wrap">{r.log.join("\n")}</pre>
                          <div className="mt-2 text-xs">
                            <div className="text-slate-400 mb-1">Bugs abertos ou reabertos por esta rodada: {r.bugs.length}</div>
                            {r.bugs.length > 0 && (
                              <ul className="space-y-1">
                                {r.bugs.map((b) => (
                                  <li key={b.id} className="flex gap-2"><span className="text-slate-500 shrink-0">{b.severity}</span><Link to="/bugs" className="text-indigo-300 underline break-words">{b.title.split("\n")[0].slice(0, 140)}</Link></li>
                                ))}
                              </ul>
                            )}
                            {r.bugs.length > 0 && <div className="text-slate-500 mt-1">Para mandar ao QA Manager ou ao ClickUp: <Link to="/advanced" className="underline text-indigo-300">Avançado → Enviar ao QA Manager</Link> (você revisa antes de enviar).</div>}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">Detalhes completos e bugs desta rodada: <Link to="/history" className="underline text-indigo-300">Histórico</Link> e <Link to="/bugs" className="underline text-indigo-300">Bugs</Link>.</div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
