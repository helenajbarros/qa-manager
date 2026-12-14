import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, apiErrorMessage, downloadFile, downloadErrorMessage } from "../api/client";
import ProjectSelect, { useProject } from "../components/ProjectSelect";

interface Summary {
  title: string;
  baseUrl: string;
  source: string | null;
  endpoints: number;
  secured: number;
  allowWrites: boolean;
  authHeader: string;
  authPrefix: string;
  tests: number;
  skippedWrites: number;
  kinds: Record<string, number>;
  groups: { name: string; endpoints: number }[];
}

const KIND_LABEL: Record<string, string> = {
  happy: "caminho feliz + formato da resposta",
  auth: "exige autenticação (401/403)",
  "required-param": "parâmetro obrigatório ausente",
  notfound: "recurso inexistente (404)",
  "required-body": "corpo sem campo obrigatório",
  "wrong-type": "tipo errado no corpo",
};

const FORMATS = [
  { id: "playwright", label: "Playwright", sub: "TypeScript · APIRequestContext" },
  { id: "postman", label: "Postman / Newman", sub: "coleção + ambiente" },
  { id: "pytest", label: "pytest + requests", sub: "Python" },
  { id: "restassured", label: "REST Assured", sub: "Java · JUnit 5 · Maven" },
];

export default function ApiTests() {
  const { projects, projectId, setProjectId, loaded } = useProject();
  const navigate = useNavigate();
  const [spec, setSpec] = useState<Summary | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [lang, setLang] = useState<"pt" | "en">("pt");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  async function reload() {
    if (!projectId) return;
    try {
      const { data } = await api.get(`/api-spec?projectId=${projectId}`);
      setSpec(data.spec);
      setHasToken(!!data.hasToken);
      setBaseUrl(data.spec?.baseUrl || "");
    } catch (err) {
      setError(apiErrorMessage(err, "Erro ao carregar o contrato."));
    }
  }
  useEffect(() => {
    setSpec(null);
    setInfo([]);
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function importSpec() {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/api-spec", { projectId, url: url.trim() || undefined, text: text.trim() || undefined, baseUrl: baseUrl.trim() || undefined });
      setSpec(data.spec);
      setBaseUrl(data.spec.baseUrl);
      setInfo(data.warnings || []);
      setUrl("");
      setText("");
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui importar o contrato."));
    } finally {
      setBusy(false);
    }
  }

  async function save(patch: Record<string, unknown>) {
    setError("");
    try {
      const { data } = await api.put("/api-spec", { projectId, ...patch });
      setSpec(data.spec);
      if (patch.token) {
        setToken("");
        setHasToken(true);
      }
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui salvar."));
    }
  }

  async function remove() {
    if (!window.confirm("Remover o contrato deste projeto? Os testes de API já criados continuam, mas deixam de ser atualizados.")) return;
    await api.delete(`/api-spec?projectId=${projectId}`);
    setSpec(null);
  }

  async function exportAs(format: string) {
    setExporting(format);
    setError("");
    try {
      await downloadFile("/api-spec/export", "api.zip", { projectId, format, options: { language: lang, envStyle: lang === "en" ? "en" : "pt", envPrefix: lang === "en" ? "QA" : "PERFIL" } });
    } catch (err) {
      setError(await downloadErrorMessage(err, "Não consegui gerar o projeto de API."));
    } finally {
      setExporting("");
    }
  }

  async function runApiOnly() {
    setError("");
    try {
      await api.post("/autopilot", { projectId, apiOnly: true });
      navigate("/");
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui iniciar."));
    }
  }

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-semibold mb-1">Testes de API</h1>
      <p className="text-sm text-slate-400 mb-6">
        Importe o contrato (OpenAPI / Swagger): o agente gera os testes de status, formato da resposta, autenticação e erros, roda junto com o Autopilot — e você exporta para Playwright, Postman, pytest ou REST Assured.
      </p>

      {loaded && projects.length === 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6 text-sm text-slate-300">
          Crie um projeto antes. <Link to="/projects" className="text-indigo-400 underline">Ir para Projetos</Link>.
        </div>
      )}

      {projects.length > 0 && (
        <div className="mb-4">
          <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
        </div>
      )}

      {error && <div className="mb-4 text-sm text-red-300 bg-red-950/40 border border-red-800/60 rounded-lg p-3">{error}</div>}

      {projectId && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-4">
          <div className="text-sm font-medium mb-3">{spec ? "Atualizar contrato" : "Importar contrato"}</div>
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.meusistema.com/openapi.json  (ou /swagger.json, .yaml)"
                className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              />
              <button onClick={() => fileRef.current?.click()} className="text-sm bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-lg">Escolher arquivo</button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,.yaml,.yml"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setText(await f.text());
                  e.target.value = "";
                }}
              />
            </div>
            {text && <div className="text-xs text-emerald-400">Arquivo carregado ({Math.round(text.length / 1024)} KB). <button className="underline text-slate-400" onClick={() => setText("")}>limpar</button></div>}
            <div className="flex gap-2 items-center">
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="URL base da API (opcional — usa a do contrato)"
                className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              />
              <button
                onClick={importSpec}
                disabled={busy || (!url.trim() && !text.trim())}
                className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-medium px-5 py-2 rounded-lg text-sm"
              >
                {busy ? "Lendo…" : "Importar"}
              </button>
            </div>
            <div className="text-xs text-slate-500">Use só APIs suas ou com autorização. Prefira o ambiente de homologação.</div>
          </div>
          {info.map((w, i) => (
            <div key={i} className="mt-2 text-xs text-amber-300">⚠ {w}</div>
          ))}
        </div>
      )}

      {spec && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            {[
              ["endpoints", spec.endpoints],
              ["exigem token", spec.secured],
              ["testes gerados", spec.tests],
              ["não gerados (escrita)", spec.skippedWrites],
            ].map(([label, v]) => (
              <div key={label as string} className="bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3">
                <div className="text-2xl font-semibold">{v}</div>
                <div className="text-xs text-slate-500">{label}</div>
              </div>
            ))}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-4 space-y-4">
            <div className="text-sm font-medium">{spec.title}</div>
            {spec.secured > 0 && !hasToken && (
              <div className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-3">
                ⚠ {spec.secured} endpoint(s) exigem token e nenhum foi cadastrado: os testes autenticados vão falhar com 401. Faça login na API, copie o token e cole em “Token / chave da API”.
              </div>
            )}
            {/(localhost|127\.0\.0\.1)/.test(spec.baseUrl) && (
              <div className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-3">
                ⚠ A URL base usa <code>localhost</code>. Se o QA Autopilot roda no Docker, ele não enxerga o seu computador por esse nome: use <code>host.docker.internal</code> no lugar (ex.: http://host.docker.internal:3002).
              </div>
            )}
            <div className="grid md:grid-cols-2 gap-3 text-sm">
              <label className="block">
                <span className="text-xs text-slate-500">URL base da API</span>
                <div className="flex gap-2 mt-1">
                  <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none focus:border-indigo-500" />
                  <button onClick={() => save({ baseUrl })} className="text-xs bg-slate-800 hover:bg-slate-700 px-3 rounded-lg">Salvar</button>
                </div>
              </label>
              <label className="block">
                <span className="text-xs text-slate-500">Token / chave da API {hasToken && <span className="text-emerald-400">· já cadastrado</span>}</span>
                <div className="flex gap-2 mt-1">
                  <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={hasToken ? "•••••••• (deixe vazio para manter)" : "cole o token de TESTE"} className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none focus:border-indigo-500" />
                  <button onClick={() => token && save({ token })} disabled={!token} className="text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-3 rounded-lg">Salvar</button>
                </div>
              </label>
              <label className="block">
                <span className="text-xs text-slate-500">Cabeçalho de autenticação</span>
                <div className="flex gap-2 mt-1">
                  <input defaultValue={spec.authHeader} onBlur={(e) => e.target.value !== spec.authHeader && save({ authHeader: e.target.value })} className="w-40 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none focus:border-indigo-500" />
                  <input defaultValue={spec.authPrefix} onBlur={(e) => e.target.value !== spec.authPrefix && save({ authPrefix: e.target.value })} className="w-28 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none focus:border-indigo-500" title="Prefixo (ex.: 'Bearer ')" />
                </div>
              </label>
              <label className="flex items-start gap-2 text-slate-300">
                <input type="checkbox" className="mt-1" checked={spec.allowWrites} onChange={(e) => save({ allowWrites: e.target.checked })} />
                <span>
                  Testes que escrevem dados (POST/PUT/PATCH/DELETE)
                  <span className="block text-xs text-amber-300/90">Podem criar, alterar ou apagar registros. Ligue só em homologação.</span>
                </span>
              </label>
            </div>

            <div>
              <div className="text-xs text-slate-500 mb-1">O que será testado</div>
              <ul className="text-xs text-slate-300 grid md:grid-cols-2 gap-x-6 gap-y-0.5">
                {Object.entries(spec.kinds).map(([k, n]) => (
                  <li key={k}>{n} × {KIND_LABEL[k] || k}</li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button onClick={runApiOnly} className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium px-5 py-2 rounded-lg">▶ Rodar só a API agora</button>
              <button onClick={remove} className="text-xs text-slate-500 hover:text-red-400">remover contrato</button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm font-medium">Exportar testes de API</div>
              <label className="text-xs text-slate-400 flex items-center gap-2">
                Idioma
                <select value={lang} onChange={(e) => setLang(e.target.value as "pt" | "en")} className="bg-slate-800 border border-slate-700 rounded px-1.5 py-1">
                  <option value="pt">Português</option>
                  <option value="en">English</option>
                </select>
              </label>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => exportAs(f.id)}
                  disabled={!!exporting}
                  className="text-left rounded-xl border border-slate-700 hover:border-indigo-500 px-4 py-3 disabled:opacity-50"
                >
                  <div className="text-sm font-medium">{exporting === f.id ? "Gerando…" : `⬇ ${f.label}`}</div>
                  <div className="text-xs text-slate-500">{f.sub}</div>
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-500 mt-3">O token nunca vai no arquivo: fica no <code>.env</code> (ou na variável do Postman).</div>
          </div>
        </>
      )}
    </div>
  );
}
