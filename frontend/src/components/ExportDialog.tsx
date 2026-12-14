import { useEffect, useMemo, useState } from "react";
import { api, apiErrorMessage, downloadFile, downloadErrorMessage } from "../api/client";

interface FrameworkInfo {
  id: string;
  label: string;
  language: string;
  styles: ("simple" | "pom" | "bdd")[];
}
interface Preview {
  total: number;
  passed: number;
  failed: number;
  modules: { name: string; count: number; failed: number }[];
  profiles: string[];
  /** o que mudou desde a última exportação, por formato */
  news?: Record<string, { added: number; changed: number; removed: number }>;
}

interface Options {
  framework: string;
  style: "simple" | "pom" | "bdd";
  language: "pt" | "en";
  envPrefix: string;
  envStyle: "pt" | "en";
  testData: "generated" | "fixed";
  includeFailed: boolean;
  clientReady: boolean;
  extras: { readme: boolean; ci: boolean; report: boolean; evidence: boolean };
  quality: boolean;
  scriptLang: "ts" | "js";
  runner: "junit5" | "testng";
  versions: Record<string, string>;
}

interface LibInfo {
  id: string;
  label: string;
  eco: "maven" | "npm" | "pip";
  def: string;
  suggest: string[];
  client: string | null;
  adopted?: boolean;
}

/** compara só números (3.141.59 < 4.25.0); suficiente para avisar "o cliente está numa versão mais antiga" */
function older(client: string, target: string): boolean {
  const n = (v: string) => (v.match(/\d+/g) || []).slice(0, 3).map(Number);
  const a = n(client);
  const b = n(target);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  return false;
}

const major = (v: string) => Number((v.match(/\d+/) || ["0"])[0]);

interface ClientFit {
  fit: {
    summary: string;
    warnings: string[];
    placement: boolean;
    recommended: { framework: string; style: "simple" | "pom" | "bdd"; runner: "junit5" | "testng"; language: "pt" | "en" };
    counts: { tests: number; pages: number; steps: number; features: number };
  };
  filename: string;
}

const DEFAULTS: Options = {
  framework: "playwright",
  style: "simple",
  language: "pt",
  envPrefix: "PERFIL",
  envStyle: "pt",
  testData: "generated",
  includeFailed: true,
  clientReady: true,
  extras: { readme: true, ci: true, report: true, evidence: true },
  quality: true,
  scriptLang: "ts",
  runner: "junit5",
  versions: {},
};

const isJava = (id: string) => id === "playwright-java" || id === "selenium-java";

const STYLE_INFO: Record<string, { label: string; hint: string }> = {
  simple: { label: "Simples", hint: "um arquivo por módulo, direto ao ponto" },
  pom: { label: "Page Object Model", hint: "elementos e ações de cada tela em classes" },
  bdd: { label: "BDD (Gherkin)", hint: "cenários legíveis + passos reutilizáveis" },
};

function load(): Options {
  try {
    const raw = localStorage.getItem("exportOptions");
    return raw ? { ...DEFAULTS, ...JSON.parse(raw), extras: { ...DEFAULTS.extras, ...(JSON.parse(raw).extras || {}) } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <div className="text-xs uppercase tracking-wide text-slate-500 mb-2">{title}</div>
      {children}
    </div>
  );
}

/** Painel "Exportar projeto de testes": o cliente escolhe ferramenta, estilo, idioma, variáveis e o que entra. */
export default function ExportDialog({ projectId, ids, onClose }: { projectId: string; ids?: string[]; onClose: () => void }) {
  const [frameworks, setFrameworks] = useState<FrameworkInfo[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [opts, setOpts] = useState<Options>(load);
  const [modules, setModules] = useState<string[]>([]); // vazio = todos
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [client, setClient] = useState<ClientFit | null>(null);
  const [useFit, setUseFit] = useState(true);
  const [clientBusy, setClientBusy] = useState(false);
  const [libs, setLibs] = useState<LibInfo[]>([]);
  const [done, setDone] = useState<{ fitted: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    api.get(`/autopilot/client-project?projectId=${projectId}`).then((r) => { setClient(r.data || null); if (r.data) applyClient(r.data); }).catch(() => {});
    api.get("/autopilot/export/options").then((r) => setFrameworks(r.data.frameworks)).catch(() => {});
    api
      .get(`/autopilot/export/preview?projectId=${projectId}`)
      .then((r) => setPreview(r.data))
      .catch((err) => setError(apiErrorMessage(err, "Não consegui ler os testes do projeto.")));
  }, [projectId]);

  useEffect(() => {
    api
      .get(`/autopilot/export/libs?projectId=${projectId}&framework=${opts.framework}&style=${opts.style}&runner=${opts.runner}`)
      .then((r) => setLibs(r.data.libs || []))
      .catch(() => setLibs([]));
  }, [projectId, opts.framework, opts.style, opts.runner, client]);

  const fw = frameworks.find((f) => f.id === opts.framework) || frameworks[0];
  const set = <K extends keyof Options>(k: K, v: Options[K]) => setOpts((o) => ({ ...o, [k]: v }));
  useEffect(() => {
    if (fw && !fw.styles.includes(opts.style)) set("style", "simple");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.framework, frameworks.length]);

  const fitActive = !!client?.fit.placement && useFit && isJava(opts.framework);
  const sample = useMemo(() => {
    const field = opts.envStyle === "en" ? "PASSWORD" : "SENHA";
    return [opts.envPrefix, "ADMIN", field].filter(Boolean).join("_");
  }, [opts.envPrefix, opts.envStyle]);

  const selectedCount = useMemo(() => {
    if (!preview) return 0;
    if (ids?.length) return ids.length;
    const rows = modules.length ? preview.modules.filter((m) => modules.includes(m.name)) : preview.modules;
    return rows.reduce((n, m) => n + (opts.includeFailed ? m.count : m.count - m.failed), 0);
  }, [preview, modules, opts.includeFailed, ids]);

  function applyClient(c: ClientFit) {
    const r = c.fit.recommended;
    setOpts((o) => ({ ...o, framework: r.framework, style: r.style, runner: r.runner, language: r.language }));
  }

  async function sendClientProject(file?: File | null) {
    if (!file) return;
    setError("");
    if (file.size > 6 * 1024 * 1024) return setError("O zip passa de 6 MB. Envie sem node_modules, target ou build.");
    setClientBusy(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const { data } = await api.post("/autopilot/client-project", { projectId, filename: file.name, contentBase64: btoa(bin) });
      setClient(data);
      setUseFit(true);
      applyClient(data);
    } catch (err) {
      setError(apiErrorMessage(err, "Não consegui ler o projeto do cliente."));
    } finally {
      setClientBusy(false);
    }
  }

  async function removeClient() {
    await api.delete(`/autopilot/client-project?projectId=${projectId}`);
    setClient(null);
  }

  async function download() {
    setBusy(true);
    setError("");
    try {
      localStorage.setItem("exportOptions", JSON.stringify(opts));
      const headers = await downloadFile("/autopilot/export", "testes.zip", { projectId, ids: ids?.length ? ids : undefined, modules: modules.length ? modules : undefined, options: opts, useFit: fitActive });
      if (headers["x-export-fitted"] === "1") setDone({ fitted: true });
      else onClose();
    } catch (err) {
      setError(await downloadErrorMessage(err, "Não consegui gerar o projeto."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold">Exportar projeto de testes</h2>
            <p className="text-xs text-slate-500">Escolha como o cliente vai receber. Senhas nunca vão no arquivo.</p>
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-200 text-lg leading-none">✕</button>
        </div>

        {done ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-100">
            <div className="font-medium mb-1">Pronto! O arquivo foi baixado.</div>
            <p className="text-emerald-200/80">
              Extraia o zip <b>por cima</b> do projeto do cliente (ele só adiciona arquivos novos, nada é alterado) e leia <code>autopilot/INTEGRACAO.md</code>: ali estão as dependências
              que faltam e o comando para rodar.
            </p>
            <button onClick={onClose} className="mt-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-medium px-4 py-1.5 rounded-lg text-sm">Fechar</button>
          </div>
        ) : null}
        {!done && (
          <>
        <Section title="1. Projeto do cliente (opcional)">
          {client ? (
            <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-slate-200">{client.fit.summary}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {client.filename} · {client.fit.counts.tests} teste(s), {client.fit.counts.pages} página(s), {client.fit.counts.features} feature(s)
                  </div>
                </div>
                <div className="shrink-0 space-x-3 text-xs">
                  <button className="text-indigo-300 hover:underline" onClick={() => applyClient(client)}>usar as escolhas dele</button>
                  <button className="text-slate-500 hover:text-red-300" onClick={removeClient}>remover</button>
                </div>
              </div>
              {client.fit.warnings.map((w) => (
                <div key={w} className="text-xs text-amber-300 mt-1">⚠ {w}</div>
              ))}
              {client.fit.placement ? (
                <label className="mt-2 flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" className="mt-0.5" checked={useFit} disabled={!isJava(opts.framework)} onChange={(e) => setUseFit(e.target.checked)} />
                  <span>
                    <b>Encaixar no projeto dele</b> — gera só arquivos novos, nas pastas e pacotes dele, para extrair por cima.
                    {!isJava(opts.framework) && <span className="text-slate-500"> (escolha uma ferramenta Java abaixo)</span>}
                  </span>
                </label>
              ) : (
                <div className="mt-2 text-xs text-slate-500">Para este tipo de projeto o robô ajusta ferramenta e estilo; o encaixe automático nas pastas existe para Java.</div>
              )}
            </div>
          ) : (
            <label className={`block rounded-xl border border-dashed border-slate-700 hover:border-slate-500 p-3 text-sm text-slate-400 cursor-pointer ${clientBusy ? "opacity-60" : ""}`}>
              <input type="file" accept=".zip" className="hidden" disabled={clientBusy} onChange={(e) => sendClientProject(e.target.files?.[0])} />
              {clientBusy ? "Lendo o projeto…" : "O cliente já tem um projeto de testes? Envie o .zip dele (sem node_modules/target) e o robô segue o mesmo padrão."}
            </label>
          )}
        </Section>

        <Section title="2. Ferramenta">
          <div className="grid sm:grid-cols-3 gap-2">
            {frameworks.map((f) => (
              <button
                key={f.id}
                onClick={() => set("framework", f.id)}
                className={`text-left rounded-xl border px-3 py-2 ${opts.framework === f.id ? "border-indigo-500 bg-indigo-500/10" : "border-slate-700 hover:border-slate-500"}`}
              >
                <div className="text-sm font-medium">{f.label}</div>
                <div className="text-xs text-slate-500">{f.language}</div>
              </button>
            ))}
          </div>
          {isJava(opts.framework) && (
            <div className="mt-3 flex items-center gap-4 text-sm">
              <span className="text-slate-500 text-xs">Executor dos testes</span>
              {(["junit5", "testng"] as const).map((r) => (
                <label key={r} className="flex items-center gap-2">
                  <input type="radio" checked={opts.runner === r} onChange={() => set("runner", r)} />
                  {r === "junit5" ? "JUnit 5" : "TestNG"}
                </label>
              ))}
            </div>
          )}
        </Section>

        <Section title="3. Estilo do código">
          <div className="grid sm:grid-cols-3 gap-2">
            {(["simple", "pom", "bdd"] as const).map((s) => {
              const enabled = !!fw?.styles.includes(s);
              return (
                <button
                  key={s}
                  disabled={!enabled}
                  onClick={() => set("style", s)}
                  className={`text-left rounded-xl border px-3 py-2 disabled:opacity-40 ${opts.style === s ? "border-indigo-500 bg-indigo-500/10" : "border-slate-700 hover:border-slate-500"}`}
                >
                  <div className="text-sm font-medium">{STYLE_INFO[s].label}</div>
                  <div className="text-xs text-slate-500">{enabled ? STYLE_INFO[s].hint : "não disponível nesta ferramenta"}</div>
                </button>
              );
            })}
          </div>
          {opts.framework === "cypress" && opts.style === "bdd" && (
            <div className="mt-2 text-xs text-amber-300">Cypress + BDD foi validado quanto a tipos e lint, mas o navegador do Cypress não pôde ser executado no gerador — rode uma vez para confirmar.</div>
          )}
          {isJava(opts.framework) && (
            <div className="mt-2 text-xs text-slate-500">Projeto Java: Maven, Java 17+. As dependências são baixadas pelo Maven na primeira execução.</div>
          )}
        </Section>

        <details className="mb-5 rounded-xl border border-slate-800 p-3" open={libs.some((l) => l.client && major(l.client) < major(opts.versions[l.id] || l.def))}>
          <summary className="cursor-pointer text-sm text-slate-300">
            4. Versões das bibliotecas{" "}
            <span className="text-slate-500">
              {libs.map((l) => `${l.label} ${opts.versions[l.id] || l.def}`).slice(0, 3).join(" · ")}
              {libs.length > 3 ? " …" : ""}
            </span>
          </summary>
          <div className="mt-3 space-y-2">
            {libs.map((l) => {
              const value = opts.versions[l.id] || "";
              const target = value || l.def;
              const isOld = !!l.client && older(l.client, target);
              const bigJump = isOld && major(l.client!) < major(target);
              return (
                <div key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-44 text-slate-300">{l.label}</span>
                  <input
                    list={`v-${l.id}`}
                    value={value}
                    placeholder={l.def}
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      setOpts((o) => {
                        const next = { ...o.versions };
                        if (v) next[l.id] = v;
                        else delete next[l.id];
                        return { ...o, versions: next };
                      });
                    }}
                    className="w-32 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 outline-none focus:border-indigo-500"
                  />
                  <datalist id={`v-${l.id}`}>
                    {l.suggest.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                  {l.adopted && !value && <span className="text-xs text-emerald-300">usando a do cliente</span>}
                  {l.client && (
                    <span className={`text-xs ${isOld ? "text-amber-300" : "text-slate-500"}`}>
                      cliente: {l.client}
                      {bigJump ? " → será gerado o guia de migração" : isOld ? " (um pouco mais antiga, sem mudanças que quebram)" : ""}
                    </span>
                  )}
                </div>
              );
            })}
            <div className="text-xs text-slate-500">
              Em branco = versão padrão (a que o código foi escrito para usar). {libs.some((l) => l.eco !== "maven") && "Em npm e Python vale também “latest” (a instalação pega a mais nova). "}
              O robô não consulta a internet: confira a última versão no Maven Central, npm ou PyPI. As versões escolhidas aparecem no README do projeto.
            </div>
          </div>
        </details>

        <Section title="5. Quais testes">
          {preview ? (
            <>
              <div className="text-xs text-slate-500 mb-2">
                {ids?.length ? `${ids.length} teste(s) selecionado(s) na lista.` : `${preview.total} teste(s) no projeto — ${preview.passed} passaram, ${preview.failed} falharam na última rodada.`}
                {!ids?.length && (() => {
                  const n = preview.news?.[opts.framework];
                  if (!n) return <span className="block text-slate-500">Primeira exportação neste formato: o README começa o histórico de novidades.</span>;
                  const parts = [n.added ? `${n.added} novo(s)` : "", n.changed ? `${n.changed} alterado(s)` : "", n.removed ? `${n.removed} removido(s)` : ""].filter(Boolean);
                  return <span className="block text-slate-500">Desde a última exportação: {parts.length ? parts.join(", ") : "nenhuma mudança"} — vai no README (seção “Novidades”).</span>;
                })()}
              </div>
              {!ids?.length && preview.modules.length > 1 && (
                <div className="grid sm:grid-cols-2 gap-1 mb-3 max-h-32 overflow-y-auto">
                  {preview.modules.map((m) => (
                    <Check key={m.name} checked={modules.length === 0 || modules.includes(m.name)} onChange={(v) => {
                      const all = preview.modules.map((x) => x.name);
                      const current = modules.length ? modules : all;
                      const next = v ? [...new Set([...current, m.name])] : current.filter((x) => x !== m.name);
                      setModules(next.length === all.length ? [] : next);
                    }}>
                      {m.name} <span className="text-slate-500">({m.count}{m.failed ? `, ${m.failed} ❌` : ""})</span>
                    </Check>
                  ))}
                </div>
              )}
              <Check checked={opts.includeFailed} onChange={(v) => set("includeFailed", v)}>
                Incluir os testes que falharam <span className="text-slate-500">(sem “pronto para o cliente”, entram marcados com ⚠ no código)</span>
              </Check>
              <Check checked={opts.clientReady} onChange={(v) => set("clientReady", v)}>
                Pronto para o cliente <span className="text-slate-500">(sem comentários de falha, sem resultado da plataforma no README e sem o arquivo de resultado)</span>
              </Check>
            </>
          ) : (
            !error && <div className="text-xs text-slate-500">Carregando…</div>
          )}
        </Section>

        <details className="mb-5 rounded-xl border border-slate-800 p-3">
          <summary className="cursor-pointer text-sm text-slate-300">Mais opções <span className="text-slate-500">(idioma, variáveis .env, dados de teste, extras)</span></summary>
          <div className="mt-4">
        <Section title="Idioma do projeto (README, comentários, Gherkin)">
          <div className="flex gap-4 text-sm">
            {(["pt", "en"] as const).map((l) => (
              <label key={l} className="flex items-center gap-2">
                <input type="radio" checked={opts.language === l} onChange={() => set("language", l)} />
                {l === "pt" ? "Português" : "English"}
              </label>
            ))}
          </div>
        </Section>

        <Section title="Variáveis de ambiente (.env)">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              Prefixo
              <input
                value={opts.envPrefix}
                onChange={(e) => set("envPrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))}
                className="w-28 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 outline-none focus:border-indigo-500"
              />
            </label>
            <label className="flex items-center gap-2">
              Nomes
              <select value={opts.envStyle} onChange={(e) => set("envStyle", e.target.value as "pt" | "en")} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1">
                <option value="pt">USUARIO / SENHA</option>
                <option value="en">USERNAME / PASSWORD</option>
              </select>
            </label>
            <code className="text-xs bg-slate-950 border border-slate-800 rounded px-2 py-1 text-emerald-300">{sample}</code>
          </div>
        </Section>

        <Section title="Dados de teste">
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={opts.testData === "generated"} onChange={() => set("testData", "generated")} />
              Gerados a cada execução (CPF, e-mail único…)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={opts.testData === "fixed"} onChange={() => set("testData", "fixed")} />
              Fixos (gravados no código)
            </label>
          </div>
        </Section>

        <Section title="O que vai no arquivo">
          <div className="grid sm:grid-cols-2 gap-2">
            <Check checked={opts.extras.readme} onChange={(v) => set("extras", { ...opts.extras, readme: v })}>README com como rodar</Check>
            <Check checked={opts.extras.ci} onChange={(v) => set("extras", { ...opts.extras, ci: v })}>Pipeline de CI (GitHub Actions)</Check>
            <Check checked={opts.extras.report} onChange={(v) => set("extras", { ...opts.extras, report: v })}>Resumo do resultado na plataforma</Check>
            <Check checked={opts.extras.evidence} onChange={(v) => set("extras", { ...opts.extras, evidence: v })}>Vídeo e prints de cada execução</Check>
            {(opts.framework === "playwright" || opts.framework === "cypress") && (
              <Check checked={opts.scriptLang === "js"} onChange={(v) => set("scriptLang", v ? "js" : "ts")}>Gerar em JavaScript (em vez de TypeScript)</Check>
            )}
            {(opts.framework === "playwright" || opts.framework === "cypress") && (
              <Check checked={opts.quality} onChange={(v) => set("quality", v)}>{opts.scriptLang === "js" ? "Qualidade: ESLint + Prettier" : "Qualidade: ESLint + Prettier + TypeScript estrito"}</Check>
            )}
            {opts.framework === "playwright-python" && (
              <Check checked={opts.quality} onChange={(v) => set("quality", v)}>Qualidade: Ruff (lint)</Check>
            )}
          </div>
        </Section>

          </div>
        </details>

        {error && <div className="mb-3 text-sm text-red-300 bg-red-950/40 border border-red-800/60 rounded-lg p-3">{error}</div>}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <div className="text-xs text-slate-500">{preview ? `${selectedCount} teste(s) no arquivo` : ""}</div>
          <div className="flex gap-2">
            <button onClick={onClose} className="text-sm text-slate-400 hover:text-slate-200 px-4 py-2">Cancelar</button>
            <button
              onClick={download}
              disabled={busy || !preview || selectedCount === 0}
              className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-medium px-5 py-2 rounded-lg text-sm"
            >
              {busy ? "Gerando…" : fitActive ? "⬇ Baixar (para extrair no projeto)" : "⬇ Baixar"}
            </button>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
