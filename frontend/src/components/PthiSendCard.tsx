import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";

interface Item {
  title: string;
  status: "enviado" | "ja-existia" | "ensaio" | "falhou";
  detail: string;
}
interface Result {
  dryRun: boolean;
  total: number;
  sent: number;
  existing: number;
  failed: number;
  items: Item[];
}

const input = "w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500";
const ICON: Record<Item["status"], string> = { enviado: "✔", "ja-existia": "＝", ensaio: "◌", falhou: "✖" };

/** Cria os casos de teste na tela de cenários do próprio sistema testado (o projeto selecionado), como uma pessoa faria. */
export default function PthiSendCard({ projectId, projectName, tag }: { projectId: string; projectName: string; tag: string }) {
  const [screenUrl, setScreenUrl] = useState("");
  const [includeAuto, setIncludeAuto] = useState(false);
  const [profile, setProfile] = useState("");
  const [profiles, setProfiles] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [res, setRes] = useState<Result | null>(null);

  useEffect(() => {
    setRes(null);
    setErr("");
    if (!projectId) return;
    api.get("/autopilot/pthi/config", { params: { projectId } }).then(({ data }) => {
      setScreenUrl(data.screenUrl || "");
      setIncludeAuto(!!data.includeAuto);
      setProfile(data.profile || "");
    }).catch(() => {});
    api.get("/autopilot/permissions", { params: { projectId } }).then(({ data }) => setProfiles(data.profiles || [])).catch(() => {});
  }, [projectId]);

  async function send(dryRun: boolean) {
    if (!dryRun && !window.confirm(`Criar os casos de teste na tela de cenários do sistema?\n\nCada cenário leva a tag ${tag} no título e não duplica os que já foram enviados. Só use em homologação.`)) return;
    setBusy(dryRun ? "dry" : "send");
    setErr("");
    try {
      const { data } = await api.post("/autopilot/pthi/send", { projectId, screenUrl, includeAuto, profile, dryRun, tag });
      setRes(data);
    } catch (e) {
      setErr(apiErrorMessage(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <details className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6">
      <summary className="cursor-pointer text-sm font-medium">
        Enviar os casos para a tela de cenários de {projectName}
        <span className="text-slate-500 text-xs ml-2">{screenUrl ? "configurado" : "não configurado"}</span>
      </summary>
      <div className="mt-4 space-y-3 text-sm">
        <p className="text-xs text-slate-400">
          Só aparece para o sistema testado selecionado (o QA Manager tem o card dele). O robô entra com o login e a senha do perfil de acesso (Massa de dados → Acessos) de {projectName}, abre a tela de cenários, clica em criar e preenche título, descrição, passos, resultado esperado, prioridade e módulo pelos nomes dos campos. Só funciona com o ambiente marcado como Homologação/Teste.
        </p>
        <label className="text-xs text-slate-400 block">
          Endereço da tela de cenários
          <input value={screenUrl} onChange={(e) => setScreenUrl(e.target.value)} className={input + " mt-1"} placeholder="https://sistema-homolog.empresa.com/cenarios" />
        </label>
        <label className="text-xs text-slate-400 block">
          Enviar com o login do perfil
          <select value={profile} onChange={(e) => setProfile(e.target.value)} className={input + " mt-1"}>
            <option value="">O login padrão do projeto</option>
            <option value="__caso__">O perfil de cada caso (pré-condição “logado como Gestor”)</option>
            {profiles.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="block mt-1 text-slate-500">Os cenários ficam criados no sistema por esse perfil. Se o caso pede um perfil que não tem login em Massa de dados, ele não é enviado com outro login.</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input type="checkbox" checked={includeAuto} onChange={(e) => setIncludeAuto(e.target.checked)} />
          Incluir também os testes técnicos gerados pelo robô (por padrão só vão os seus casos, ex.: cadastro de edital)
        </label>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => send(true)} disabled={!!busy || !screenUrl} className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-100 px-4 py-2 rounded-lg text-xs">{busy === "dry" ? "Testando…" : "Ensaio (1 cenário, não salva)"}</button>
          <button onClick={() => send(false)} disabled={!!busy || !screenUrl} className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-xs font-medium">{busy === "send" ? "Enviando…" : `Enviar para ${projectName}`}</button>
          <button onClick={() => api.post("/autopilot/pthi/reset", { projectId }).then(() => setErr("Ok: na próxima vez o robô reenvia todos (os que já estão na lista do sistema são pulados)."))} disabled={!!busy} className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-2 rounded-lg text-xs">Esquecer o que já enviei</button>
        </div>
        {err && <div className="text-xs text-amber-300">{err}</div>}
        {res && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-300 space-y-1">
            <div>
              {res.dryRun ? "Ensaio" : "Envio"}: {res.total} cenário(s) — {res.sent} criado(s), {res.existing} já existia(m), {res.failed} com problema.
            </div>
            {res.items.slice(0, 60).map((i, k) => (
              <div key={k} className={i.status === "falhou" ? "text-red-300" : i.status === "enviado" ? "text-emerald-300" : "text-slate-400"}>
                {ICON[i.status]} {i.title} — {i.detail}
              </div>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}
