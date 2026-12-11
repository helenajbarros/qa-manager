import { useEffect, useState, FormEvent } from "react";
import { api } from "../api/client";
import ClickupConfigCard from "../components/ClickupConfigCard";

interface Project { id: string; name: string; }
interface IntegrationSummary {
  id: string;
  provider: "github" | "jira" | "slack";
  config: Record<string, string>;
}

export default function Integrations() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [integrations, setIntegrations] = useState<IntegrationSummary[]>([]);
  const [error, setError] = useState("");

  // formulários de cada provider
  const [github, setGithub] = useState({ owner: "", repo: "", token: "" });
  const [jira, setJira] = useState({ baseUrl: "", email: "", apiToken: "", projectKey: "" });
  const [slack, setSlack] = useState({ webhookUrl: "" });
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    api.get("/projects").then((res) => {
      setProjects(res.data);
      if (res.data[0]) setProjectId(res.data[0].id);
    });
  }, []);

  async function load() {
    if (!projectId) return;
    const { data } = await api.get(`/integrations?projectId=${projectId}`);
    setIntegrations(data);
  }

  useEffect(() => { load(); }, [projectId]);

  async function save(provider: "github" | "jira" | "slack", config: Record<string, string>, e: FormEvent) {
    e.preventDefault();
    setSaving(provider);
    setError("");
    try {
      await api.post("/integrations", { projectId, provider, config });
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.error || `Erro ao salvar integração ${provider}`);
    } finally {
      setSaving(null);
    }
  }

  async function remove(id: string) {
    try {
      await api.delete(`/integrations/${id}`);
      load();
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao remover a integração. Tenta de novo.");
    }
  }

  const configured = (provider: string) => integrations.find((i) => i.provider === provider);

  return (
    <div>
      <h1 className="text-xl font-semibold text-slate-100 mb-1">🔌 Integrações</h1>
      <p className="text-sm text-slate-500 mb-6">
        Configure por projeto. Bugs abertos automaticamente pelos agentes (ou manualmente) já são
        sincronizados com GitHub/Jira e notificados no Slack quando configurados. Execuções e
        exploração também notificam o Slack quando terminam.
      </p>

      <select
        className="mb-6 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
        value={projectId}
        onChange={(e) => setProjectId(e.target.value)}
      >
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>

      {error && <div className="text-sm text-red-400 mb-4">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* GitHub */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-sm text-slate-200 font-medium mb-1">🐙 GitHub</div>
          <div className="text-xs text-slate-500 mb-3">Cria uma issue a cada bug encontrado.</div>
          {configured("github") && (
            <div className="text-xs text-emerald-400 mb-3 flex justify-between items-center">
              <span>Configurado: {configured("github")!.config.owner}/{configured("github")!.config.repo}</span>
              <button onClick={() => remove(configured("github")!.id)} className="text-slate-500 hover:text-red-400">Remover</button>
            </div>
          )}
          <form onSubmit={(e) => save("github", github, e)} className="space-y-2">
            <input
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="Dono (owner)"
              value={github.owner}
              onChange={(e) => setGithub({ ...github, owner: e.target.value })}
              required
            />
            <input
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="Repositório"
              value={github.repo}
              onChange={(e) => setGithub({ ...github, repo: e.target.value })}
              required
            />
            <input
              type="password"
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="Personal Access Token"
              value={github.token}
              onChange={(e) => setGithub({ ...github, token: e.target.value })}
              required
            />
            <button disabled={saving !== null} className="w-full bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium py-2 rounded-lg">
              {saving === "github" ? "Salvando..." : "Salvar"}
            </button>
          </form>
        </div>

        {/* Jira */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-sm text-slate-200 font-medium mb-1">📘 Jira</div>
          <div className="text-xs text-slate-500 mb-3">Cria uma issue tipo Bug a cada bug encontrado.</div>
          {configured("jira") && (
            <div className="text-xs text-emerald-400 mb-3 flex justify-between items-center">
              <span>Configurado: {configured("jira")!.config.projectKey}</span>
              <button onClick={() => remove(configured("jira")!.id)} className="text-slate-500 hover:text-red-400">Remover</button>
            </div>
          )}
          <form onSubmit={(e) => save("jira", jira, e)} className="space-y-2">
            <input
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="Base URL (ex: https://empresa.atlassian.net)"
              value={jira.baseUrl}
              onChange={(e) => setJira({ ...jira, baseUrl: e.target.value })}
              required
            />
            <input
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="E-mail da conta"
              value={jira.email}
              onChange={(e) => setJira({ ...jira, email: e.target.value })}
              required
            />
            <input
              type="password"
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="API Token"
              value={jira.apiToken}
              onChange={(e) => setJira({ ...jira, apiToken: e.target.value })}
              required
            />
            <input
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="Chave do projeto (ex: QA)"
              value={jira.projectKey}
              onChange={(e) => setJira({ ...jira, projectKey: e.target.value })}
              required
            />
            <button disabled={saving !== null} className="w-full bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium py-2 rounded-lg">
              {saving === "jira" ? "Salvando..." : "Salvar"}
            </button>
          </form>
        </div>

        {/* Slack */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-sm text-slate-200 font-medium mb-1">💬 Slack</div>
          <div className="text-xs text-slate-500 mb-3">
            Notifica quando um bug é encontrado e quando uma execução/exploração termina.
          </div>
          {configured("slack") && (
            <div className="text-xs text-emerald-400 mb-3 flex justify-between items-center">
              <span>Configurado: {configured("slack")!.config.webhookUrl}</span>
              <button onClick={() => remove(configured("slack")!.id)} className="text-slate-500 hover:text-red-400">Remover</button>
            </div>
          )}
          <form onSubmit={(e) => save("slack", slack, e)} className="space-y-2">
            <input
              type="password"
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none"
              placeholder="Incoming Webhook URL"
              value={slack.webhookUrl}
              onChange={(e) => setSlack({ webhookUrl: e.target.value })}
              required
            />
            <button disabled={saving !== null} className="w-full bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium py-2 rounded-lg">
              {saving === "slack" ? "Salvando..." : "Salvar"}
            </button>
          </form>
        </div>
      </div>
      {projectId && <ClickupConfigCard projectId={projectId} />}
    </div>
  );
}
