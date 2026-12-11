import { useEffect, useState, FormEvent } from "react";
import { api, apiErrorMessage } from "../api/client";

interface Project {
  id: string;
  name: string;
  description?: string;
  baseUrl?: string | null;
  authLoginUrl?: string | null;
  authUsername?: string | null;
  hasAuthConfigured?: boolean;
  _count?: { testCases: number; bugs: number; members: number };
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editBaseUrl, setEditBaseUrl] = useState("");
  const [editAuthLoginUrl, setEditAuthLoginUrl] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    try {
      const { data } = await api.get("/projects");
      setProjects(data);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(apiErrorMessage(err, "Erro ao carregar os projetos."));
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      await api.post("/projects", { name, description, baseUrl: baseUrl || undefined });
      setName("");
      setDescription("");
      setBaseUrl("");
      setShowForm(false);
      load();
    } catch (err: any) {
      setCreateError(apiErrorMessage(err, "Erro ao criar projeto."));
    } finally {
      setCreating(false);
    }
  }

  function startEdit(p: Project) {
    setEditingId(p.id);
    setEditName(p.name);
    setEditDescription(p.description || "");
    setEditBaseUrl(p.baseUrl || "");
    setEditAuthLoginUrl(p.authLoginUrl || "");
    setEditError(null);
  }

  async function handleUpdate(e: FormEvent, projectId: string) {
    e.preventDefault();
    setEditError(null);
    setSavingEdit(true);
    try {
      await api.put(`/projects/${projectId}`, {
        name: editName,
        description: editDescription,
        baseUrl: editBaseUrl.trim(), // vazio limpa o valor salvo
        authLoginUrl: editAuthLoginUrl.trim(),
      });
      setEditingId(null);
      load();
    } catch (err: any) {
      // Fica com o formulário aberto de propósito — se fechasse, você
      // perderia o que digitou e teria a falsa impressão de que salvou.
      setEditError(apiErrorMessage(err, "Erro ao salvar."));
    } finally {
      setSavingEdit(false);
    }
  }


  return (
    <div>
      <div className="flex justify-between items-start mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Projetos</h1>
          <p className="text-sm text-slate-500 mt-1">Sistemas que você testa, com login automático e integrações por projeto.</p>
        </div>
        <button
          onClick={() => setShowForm((s) => !s)}
          className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium px-4 py-2 rounded-lg whitespace-nowrap"
        >
          {showForm ? "Cancelar" : "+ Novo Projeto"}
        </button>
      </div>

      {loadError && (
        <div className="mb-4 text-sm text-red-300 bg-red-950/40 border border-red-800/60 rounded-lg p-3">
          {loadError}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6">
          <input
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Nome do projeto"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <textarea
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Descrição"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <input
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="URL base (ex: https://meusite.com) — usada pelo Agente Executor"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <div className="text-xs text-slate-600 mb-3">
            Login automático (pro Agente Exploratório entrar em páginas autenticadas) dá pra
            configurar depois, editando o projeto.
          </div>
          {createError && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-3">
              ❌ {createError}
            </div>
          )}
          <button
            disabled={creating}
            className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            {creating ? "Criando..." : "Criar"}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {projects.map((p) => (
          <div key={p.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            {editingId === p.id ? (
              <form onSubmit={(e) => handleUpdate(e, p.id)} className="space-y-2">
                <input
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                  placeholder="Nome do projeto"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
                <textarea
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                  placeholder="Descrição"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                />
                <input
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                  placeholder="URL base (ex: https://meusite.com)"
                  value={editBaseUrl}
                  onChange={(e) => setEditBaseUrl(e.target.value)}
                />

                <input
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                  placeholder="URL da tela de login (opcional — usa a URL base se vazio)"
                  value={editAuthLoginUrl}
                  onChange={(e) => setEditAuthLoginUrl(e.target.value)}
                />
                <div className="text-xs text-slate-500">
                  Usuário e senha de teste ficam em <a href="/test-data" className="text-indigo-400 underline">Massa de dados</a> (perfis, com senha criptografada).
                </div>

                {editError && (
                  <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-2">
                    ❌ {editError}
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    disabled={savingEdit}
                    className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium px-3 py-1.5 rounded-lg"
                  >
                    {savingEdit ? "Salvando..." : "Salvar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="text-xs text-slate-500 hover:text-slate-300 px-3 py-1.5"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="text-slate-100 font-medium mb-1">{p.name}</div>
                <div className="text-xs text-slate-500 mb-2">{p.description || "Sem descrição"}</div>
                <div className="text-xs mb-1">
                  {p.baseUrl ? (
                    <span className="text-emerald-400">🌐 {p.baseUrl}</span>
                  ) : (
                    <span className="text-amber-400">⚠ Sem URL base — Agente Executor/Exploratório não funcionam</span>
                  )}
                </div>
                <div className="text-xs mb-4">
                  {p.hasAuthConfigured ? (
                    <span className="text-indigo-400">🔐 Acesso de teste configurado</span>
                  ) : (
                    <span className="text-slate-600">🔓 Sem acesso de teste — cadastre em Massa de dados</span>
                  )}
                </div>
                <div className="flex gap-4 text-xs text-slate-500 mb-4">
                  <span>{p._count?.testCases ?? 0} casos</span>
                  <span>{p._count?.bugs ?? 0} bugs</span>
                  <span>{p._count?.members ?? 0} membros</span>
                </div>

                <button
                  onClick={() => startEdit(p)}
                  className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg mr-2"
                >
                  ✏️ Editar
                </button>

              </>
            )}
          </div>
        ))}
        {projects.length === 0 && (
          <div className="text-sm text-slate-600">Nenhum projeto ainda. Crie o primeiro acima.</div>
        )}
        {projects.length > 0 && (
          <div className="text-xs text-slate-500 pt-2">
            Próximos passos: cadastre o acesso em <a href="/test-data" className="text-indigo-400 underline">Massa de dados</a> e rode o{" "}
            <a href="/" className="text-indigo-400 underline">Autopilot</a>.
          </div>
        )}
      </div>
    </div>
  );
}
