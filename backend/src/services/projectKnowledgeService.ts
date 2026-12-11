import { query, execute } from "../database/connection";
import * as projects from "./projectsService";

/** Quais projetos a pessoa pode ver: a mesma regra da lista de projetos do sistema. */
export async function canAccessProject(userId: number, role: string, projectId: number): Promise<boolean> {
  if (!Number.isInteger(projectId) || projectId <= 0) return false;
  const list = (await projects.findAll(userId, role)) as any[];
  return list.some(p => Number(p.id) === projectId);
}

/** Tira o que parece segredo antes de guardar ou de mostrar. Defesa extra: quem envia não deveria mandar isso. */
export function scrubSecrets(text: string): string {
  return String(text ?? "")
    .replace(/\u0000/g, "")
    .replace(/\bpk_[A-Za-z0-9_]{10,}\b/g, "[removido]")
    .replace(/\bsk-[A-Za-z0-9_-]{10,}\b/g, "[removido]")
    .replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g, "[removido]")
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{12,}/gi, "$1 [removido]")
    .replace(/((?:senha|password|passwd|token|secret|api[_-]?key|chave)\s*[:=]\s*)\S+/gi, "$1[removido]")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[removido]");
}

export const SOURCES = ["autopilot", "manual"] as const;
const MAX_TITLE = 120;
export const MAX_CONTENT = 20000;

export interface KnowledgeInput { source?: unknown; title?: unknown; content?: unknown }

export function validateKnowledge(b: KnowledgeInput): { source: string; title: string; content: string } | string {
  const source = String(b?.source ?? "");
  if (!(SOURCES as readonly string[]).includes(source)) return "Origem inválida (use autopilot ou manual).";
  const title = String(b?.title ?? "").replace(/\s+/g, " ").trim();
  if (!title || title.length > MAX_TITLE) return `Informe um título de até ${MAX_TITLE} caracteres.`;
  const raw = String(b?.content ?? "");
  if (!raw.trim()) return "Informe o conteúdo.";
  if (raw.length > MAX_CONTENT) return `Conteúdo grande demais (máximo ${MAX_CONTENT} caracteres).`;
  return { source, title: scrubSecrets(title), content: scrubSecrets(raw).trim() };
}

export async function upsert(projectId: number, k: { source: string; title: string; content: string }): Promise<void> {
  const ex = await query("SELECT id FROM project_knowledge WHERE project_id=$1 AND source=$2 AND title=$3", [projectId, k.source, k.title]);
  const now = new Date().toISOString();
  if (ex.length) await execute("UPDATE project_knowledge SET content=$1, updated_at=$2 WHERE id=$3", [k.content, now, (ex[0] as any).id]);
  else await execute("INSERT INTO project_knowledge (project_id,source,title,content,updated_at) VALUES ($1,$2,$3,$4,$5)", [projectId, k.source, k.title, k.content, now]);
}

export async function list(projectId: number): Promise<{ source: string; title: string; content: string; updated_at: string }[]> {
  try {
    return (await query("SELECT source,title,content,updated_at FROM project_knowledge WHERE project_id=$1 ORDER BY updated_at DESC", [projectId])) as any[];
  } catch { return []; }
}

export interface ProjectContext {
  name: string; description: string;
  modules: { name: string; cases: string[]; total: number }[];
  bugCounts: Record<string, number>;
  environments: string[];
  /** ciclos mais recentes primeiro; só nome, status e contagem de execuções por status */
  cycles: { name: string; status: string; counts: Record<string, number> }[];
  knowledge: { source: string; title: string; content: string }[];
}

const CASES_PER_MODULE = 25;

/**
 * Contexto do projeto para o chat. Só ESTRUTURA: nomes de módulos, títulos de casos, contagens e o texto de conhecimento.
 * NUNCA inclui título, descrição ou comentário de bugs, nem dados de pessoas.
 */
export async function buildContext(projectId: number): Promise<ProjectContext> {
  const proj = ((await query("SELECT name, description FROM projects WHERE id=$1", [projectId])) as any[])[0] || {};
  const mods = (await query("SELECT id, name FROM modules WHERE project_id=$1 ORDER BY name", [projectId])) as any[];
  const cases = (await query(
    "SELECT tc.module_id, tc.title FROM test_cases tc JOIN modules m ON m.id=tc.module_id WHERE m.project_id=$1 ORDER BY tc.id", [projectId])) as any[];
  const byMod = new Map<number, string[]>();
  for (const c of cases) { const a = byMod.get(Number(c.module_id)) || []; a.push(String(c.title)); byMod.set(Number(c.module_id), a); }
  const counts = (await query("SELECT status, COUNT(*) AS n FROM bugs WHERE project_id=$1 GROUP BY status", [projectId])) as any[];
  let envs: any[] = [];
  try { envs = (await query("SELECT name FROM project_environments WHERE project_id=$1 ORDER BY sort_order, name", [projectId])) as any[]; } catch { envs = []; }
  const know = await list(projectId);
  const cycles: ProjectContext["cycles"] = [];
  try {
    const cy = (await query("SELECT id, name, status FROM test_cycles WHERE project_id=$1 ORDER BY id DESC LIMIT 5", [projectId])) as any[];
    for (const c of cy) {
      const rows = (await query("SELECT status, COUNT(*) AS n FROM test_executions WHERE cycle_id=$1 GROUP BY status", [c.id])) as any[];
      const counts: Record<string, number> = {};
      for (const r of rows) counts[String(r.status)] = Number(r.n);
      cycles.push({ name: String(c.name), status: String(c.status || ""), counts });
    }
  } catch { /* ciclos indisponíveis: o resto do contexto segue */ }
  const bugCounts: Record<string, number> = {};
  for (const r of counts) bugCounts[String(r.status)] = Number(r.n);
  return {
    name: String(proj.name || ""), description: String(proj.description || ""),
    modules: mods.map(m => { const all = byMod.get(Number(m.id)) || []; return { name: String(m.name), cases: all.slice(0, CASES_PER_MODULE), total: all.length }; }),
    bugCounts,
    environments: envs.map(e => String(e.name)),
    cycles,
    knowledge: know.map(k => ({ source: k.source, title: k.title, content: scrubSecrets(k.content) })),
  };
}
