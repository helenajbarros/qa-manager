import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";
import ProjectSelect, { useProject } from "../components/ProjectSelect";

interface Credential { id: string; profile: string; username: string; hasPassword: boolean; environment: string; source: string }
interface Field { id: string; key: string; type: string; valid: string[]; invalid: string[]; examples?: string[]; constraints?: any; source: string }
interface Suggestion { id: string; key: string; type: string; examples: string[]; constraints: any; messages: string[]; confidence: number }
interface Dataset { id: string; name: string; columns: string[]; rows: string[][] }

const TYPES = ["text", "cpf", "cnpj", "rg", "cnh", "titulo", "pis", "cartao", "placa", "renavam", "email", "phone", "cep", "date", "number", "url", "name", "fullname", "username", "address", "city", "state"];
const inputCls = "bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500";
const SOURCE: Record<string, string> = { manual: "manual", excel: "Excel", learned: "aprendido", auto: "automático" };

function describe(c: any): string {
  if (!c) return "";
  const parts: string[] = [];
  if (c.required) parts.push("obrigatório");
  if (c.minLength) parts.push(`mín. ${c.minLength}`);
  if (c.maxLength) parts.push(`máx. ${c.maxLength}`);
  if (c.pattern) parts.push("com padrão");
  return parts.join(", ");
}

export default function TestData() {
  const { projects, projectId, setProjectId } = useProject();
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [profile, setProfile] = useState("admin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [environment, setEnvironment] = useState("");

  const [fKey, setFKey] = useState("");
  const [fType, setFType] = useState("text");
  const [fValid, setFValid] = useState("");
  const [fInvalid, setFInvalid] = useState("");

  async function load() {
    if (!projectId) return;
    try {
      const { data } = await api.get(`/test-data?projectId=${projectId}`);
      setCredentials(data.credentials);
      setFields(data.fields);
      setSuggestions(data.suggestions);
      setDatasets(data.datasets);
    } catch (err) {
      setMsg({ ok: false, text: apiErrorMessage(err, "Erro ao carregar a massa de dados.") });
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const fail = (err: unknown, fallback: string) => setMsg({ ok: false, text: apiErrorMessage(err, fallback) });

  async function saveCredential(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/test-data/credentials", { projectId, profile, username, password, environment });
      setUsername(""); setPassword(""); setEnvironment("");
      setMsg({ ok: true, text: "Acesso salvo (a senha fica criptografada)." });
      load();
    } catch (err) { fail(err, "Erro ao salvar o acesso."); }
  }

  async function saveField(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/test-data/fields", { projectId, key: fKey, type: fType, valid: fValid, invalid: fInvalid });
      setFKey(""); setFValid(""); setFInvalid(""); setFType("text");
      setMsg({ ok: true, text: "Regra de campo salva." });
      load();
    } catch (err) { fail(err, "Erro ao salvar o campo."); }
  }

  async function learnFromCases() {
    try {
      const { data } = await api.post("/test-data/learn", { projectId });
      setMsg({
        ok: true,
        text: data.cases
          ? `Li ${data.cases} caso(s) de teste aprovado(s) e encontrei ${data.fields} valor(es) de campo. Veja as sugestões abaixo.`
          : "Ainda não há casos de teste aprovados (com execução que passou) para aprender.",
      });
      load();
    } catch (err) { fail(err, "Erro ao aprender com os casos."); }
  }

  async function remove(id: string) {
    await api.delete(`/test-data/${id}`).catch((err) => fail(err, "Erro ao remover."));
    load();
  }
  async function confirm(id: string) {
    await api.post(`/test-data/${id}/confirm`).catch((err) => fail(err, "Erro ao aprovar."));
    load();
  }

  async function download(path: string, filename: string) {
    try {
      const res = await api.get(path, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (err) { fail(err, "Erro ao baixar."); }
  }

  function importExcel(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64 = String(reader.result).split(",")[1] || "";
        const { data } = await api.post("/test-data/excel/import", { projectId, fileBase64: base64 });
        setMsg({
          ok: true,
          text: `Importado: ${data.credentials} acesso(s), ${data.fields} campo(s), ${data.datasets} conjunto(s).${data.warnings?.length ? " Avisos: " + data.warnings.join(" ") : ""}`,
        });
        load();
      } catch (err) { fail(err, "Erro ao importar a planilha."); }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-center gap-3 mb-1">
        <h1 className="text-2xl font-semibold">Massa de dados</h1>
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
        <div className="ml-auto flex gap-2 text-xs">
          <button onClick={() => download("/test-data/excel/template", "massa-de-dados-modelo.xlsx")} className="bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-lg">⬇ Modelo Excel</button>
          <button onClick={() => download(`/test-data/excel/export?projectId=${projectId}`, "massa-de-dados.xlsx")} disabled={!projectId} className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-3 py-2 rounded-lg">⬇ Exportar</button>
          <button onClick={learnFromCases} disabled={!projectId} className="bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-3 py-2 rounded-lg" title="Lê os seus casos de teste que passaram e sugere valores para os campos">🧠 Aprender com meus casos</button>
          <label className="bg-indigo-500 hover:bg-indigo-400 px-3 py-2 rounded-lg cursor-pointer">
            ⬆ Importar Excel
            <input type="file" accept=".xlsx" className="hidden" onChange={importExcel} />
          </label>
        </div>
      </div>
      <p className="text-sm text-slate-400 mb-5">
        Acessos e valores que o agente usa nos testes. O que você não cadastrar, ele gera sozinho (CPF/CNPJ válidos, e-mails únicos…) e
        vai aprendendo com o que vê nos formulários e nas suas gravações.
      </p>

      {msg && (
        <div className={`mb-4 text-sm rounded-lg p-3 border ${msg.ok ? "text-emerald-300 bg-emerald-950/30 border-emerald-800/50" : "text-red-300 bg-red-950/40 border-red-800/60"}`}>
          {msg.text}
        </div>
      )}

      {suggestions.length > 0 && (
        <section className="mb-6 bg-sky-950/20 border border-sky-800/40 rounded-2xl p-5">
          <h2 className="text-sm font-medium text-sky-200 mb-1">🧠 O agente aprendeu {suggestions.length} campo(s) — confirme para valer</h2>
          <p className="text-xs text-slate-400 mb-3">Aprovar transforma o que ele viu em valores válidos usados nos próximos testes. Descartar apaga a sugestão.</p>
          <div className="space-y-1.5">
            {suggestions.map((s) => (
              <div key={s.id} className="flex items-center gap-3 text-sm bg-slate-900 rounded-lg px-3 py-2">
                <span className="font-mono text-slate-200">{s.key}</span>
                <span className="text-xs text-slate-500">{s.type}</span>
                <span className="text-xs text-slate-500 truncate">{describe(s.constraints)}{s.examples?.length ? ` · ex.: ${s.examples.slice(0, 2).join(", ")}` : ""}</span>
                <button onClick={() => confirm(s.id)} className="ml-auto text-xs text-emerald-300 hover:underline">aprovar</button>
                <button onClick={() => remove(s.id)} className="text-xs text-slate-500 hover:text-red-400">descartar</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mb-6 bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <h2 className="text-sm font-medium mb-1">Acessos (perfis)</h2>
        <p className="text-xs text-slate-500 mb-3">
          Nos scripts use <code className="text-slate-300">{"{{admin.usuario}}"}</code> e <code className="text-slate-300">{"{{admin.senha}}"}</code>. O agente usa o perfil
          “admin” (ou o primeiro) para entrar no sistema. Use só contas de teste.
        </p>
        {credentials.length > 0 && (
          <table className="w-full text-sm mb-4">
            <thead><tr className="text-xs text-slate-500 text-left"><th className="py-1">Perfil</th><th>Usuário</th><th>Senha</th><th>Ambiente</th><th /></tr></thead>
            <tbody>
              {credentials.map((c) => (
                <tr key={c.id} className="border-t border-slate-800">
                  <td className="py-1.5 font-mono text-slate-200">{c.profile}</td>
                  <td className="text-slate-300">{c.username}</td>
                  <td className="text-slate-500">{c.hasPassword ? "••••••••" : "—"}</td>
                  <td className="text-slate-400">{c.environment || "—"}</td>
                  <td className="text-right"><button onClick={() => remove(c.id)} className="text-xs text-slate-500 hover:text-red-400">remover</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form onSubmit={saveCredential} className="flex flex-wrap gap-2">
          <input className={`${inputCls} w-32`} placeholder="Perfil" value={profile} onChange={(e) => setProfile(e.target.value)} required />
          <input className={`${inputCls} flex-1 min-w-[180px]`} placeholder="Usuário / e-mail" value={username} onChange={(e) => setUsername(e.target.value)} required />
          <input className={`${inputCls} w-44`} type="password" placeholder="Senha (vazio = manter)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <input className={`${inputCls} w-36`} placeholder="Ambiente (opcional)" value={environment} onChange={(e) => setEnvironment(e.target.value)} />
          <button className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm px-4 py-2 rounded-lg">Salvar acesso</button>
        </form>
      </section>

      <section className="mb-6 bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <h2 className="text-sm font-medium mb-1">Campos</h2>
        <p className="text-xs text-slate-500 mb-3">Como preencher cada campo (pelo nome que aparece na tela). Valores em branco = o agente gera. Separe vários valores com “;”.</p>
        {fields.length > 0 && (
          <table className="w-full text-sm mb-4">
            <thead><tr className="text-xs text-slate-500 text-left"><th className="py-1">Campo</th><th>Tipo</th><th>Válidos</th><th>Inválidos</th><th>Origem</th><th /></tr></thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.id} className="border-t border-slate-800 align-top">
                  <td className="py-1.5 font-mono text-slate-200">{f.key}</td>
                  <td className="text-slate-400">{f.type}</td>
                  <td className="text-slate-300">{f.valid?.length ? f.valid.join("; ") : <span className="text-slate-600">automático</span>}</td>
                  <td className="text-slate-300">{f.invalid?.length ? f.invalid.join("; ") : <span className="text-slate-600">automático</span>}</td>
                  <td className="text-xs text-slate-500">{SOURCE[f.source] || f.source}</td>
                  <td className="text-right"><button onClick={() => remove(f.id)} className="text-xs text-slate-500 hover:text-red-400">remover</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form onSubmit={saveField} className="flex flex-wrap gap-2">
          <input className={`${inputCls} w-40`} placeholder="Campo (ex.: cpf)" value={fKey} onChange={(e) => setFKey(e.target.value)} required />
          <select className={`${inputCls} w-32`} value={fType} onChange={(e) => setFType(e.target.value)}>
            {TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
          <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Válidos (a; b)" value={fValid} onChange={(e) => setFValid(e.target.value)} />
          <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Inválidos (a; b)" value={fInvalid} onChange={(e) => setFInvalid(e.target.value)} />
          <button className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm px-4 py-2 rounded-lg">Salvar campo</button>
        </form>
      </section>

      {datasets.length > 0 && (
        <section className="mb-6 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 className="text-sm font-medium mb-1">Conjuntos de dados (do Excel)</h2>
          <p className="text-xs text-slate-500 mb-3">Use <code className="text-slate-300">{"{{dados.conjunto.coluna}}"}</code> nos scripts (primeira linha do conjunto).</p>
          {datasets.map((d) => (
            <div key={d.id} className="flex items-center gap-3 text-sm py-1 border-t border-slate-800">
              <span className="font-mono text-slate-200">{d.name}</span>
              <span className="text-xs text-slate-500">{d.columns.join(", ")} · {d.rows.length} linha(s)</span>
              <button onClick={() => remove(d.id)} className="ml-auto text-xs text-slate-500 hover:text-red-400">remover</button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
