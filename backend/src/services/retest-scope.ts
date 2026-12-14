/**
 * Escopo do reteste por projeto: quais módulos (telas agrupadas) podem ser retestados, e as ligações entre
 * módulos que você ensinou ("mudar X pode afetar Y"). Guardamos só os que ficaram DE FORA do reteste;
 * módulo novo entra por padrão (nada some sem você escolher).
 */
import { prisma } from "../config/db";

const KIND = "scope";
const NAME = "retest";

export interface ModuleLink {
  from: string;
  to: string;
}
interface Stored {
  excluded: string[];
  links: ModuleLink[];
  /** módulos possivelmente afetados por uma mudança entram no reteste mesmo se desmarcados (padrão: sim) */
  autoImpact: boolean;
  /** módulos cadastrados pelo usuário para este projeto */
  registered: string[];
  /** nomes que o usuário trocou (de → para); valem nas próximas rodadas, para o robô não voltar ao nome antigo */
  aliases: Record<string, string>;
}

async function read(projectId: string): Promise<Stored> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: KIND, name: NAME } } }).catch(() => null);
  const d = (row?.data as any) || {};
  return {
    autoImpact: d.autoImpact !== false,
    registered: Array.isArray(d.registered) ? d.registered.map(String) : [],
    aliases: d.aliases && typeof d.aliases === "object" ? Object.fromEntries(Object.entries(d.aliases).map(([k, v]) => [String(k), String(v)])) : {},
    excluded: Array.isArray(d.excluded) ? d.excluded.map(String) : [],
    links: Array.isArray(d.links) ? d.links.filter((l: any) => l?.from && l?.to).map((l: any) => ({ from: String(l.from), to: String(l.to) })) : [],
  };
}

async function write(projectId: string, v: Stored) {
  if (!v.excluded.length && !v.links.length && v.autoImpact && !v.registered.length && !Object.keys(v.aliases).length) {
    await prisma.testData.deleteMany({ where: { projectId, kind: KIND, name: NAME } });
    return;
  }
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: KIND, name: NAME } },
    create: { projectId, kind: KIND, name: NAME, data: v as any, source: "manual" },
    update: { data: v as any },
  });
}

export async function loadExcluded(projectId: string): Promise<string[]> {
  return (await read(projectId)).excluded;
}

export async function saveExcluded(projectId: string, excluded: unknown): Promise<string[]> {
  const clean = [...new Set((Array.isArray(excluded) ? excluded : []).map((m) => String(m).trim()).filter(Boolean))].slice(0, 500);
  const cur = await read(projectId);
  await write(projectId, { ...cur, excluded: clean });
  return clean;
}

export async function loadRegistered(projectId: string): Promise<string[]> {
  return (await read(projectId)).registered;
}

export async function saveRegistered(projectId: string, list: unknown): Promise<string[]> {
  const clean = [...new Set((Array.isArray(list) ? list : []).map((m) => String(m).trim().slice(0, 60)).filter(Boolean))].slice(0, 200);
  const cur = await read(projectId);
  await write(projectId, { ...cur, registered: clean });
  return clean;
}

export async function loadAutoImpact(projectId: string): Promise<boolean> {
  return (await read(projectId)).autoImpact;
}

export async function saveAutoImpact(projectId: string, on: unknown): Promise<boolean> {
  const cur = await read(projectId);
  await write(projectId, { ...cur, autoImpact: on !== false });
  return on !== false;
}

export async function loadLinks(projectId: string): Promise<ModuleLink[]> {
  return (await read(projectId)).links;
}

export async function saveLinks(projectId: string, links: unknown): Promise<ModuleLink[]> {
  const seen = new Set<string>();
  const clean: ModuleLink[] = [];
  for (const l of Array.isArray(links) ? links : []) {
    const from = String((l as any)?.from || "").trim();
    const to = String((l as any)?.to || "").trim();
    if (!from || !to || from === to || seen.has(`${from}→${to}`)) continue;
    seen.add(`${from}→${to}`);
    clean.push({ from, to });
  }
  const cur = await read(projectId);
  await write(projectId, { ...cur, links: clean.slice(0, 300) });
  return clean.slice(0, 300);
}

/** Módulos do projeto (a partir dos casos ativos) com a contagem de testes e se podem ser retestados. */
export async function listModules(projectId: string): Promise<{ name: string; count: number; retest: boolean }[]> {
  const excluded = new Set(await loadExcluded(projectId));
  const cases = await prisma.testCase.findMany({ where: { projectId, status: { not: "DEPRECATED" } }, select: { module: true } });
  const counts = new Map<string, number>();
  for (const c of cases as any[]) {
    const m = String(c.module || "Geral");
    counts.set(m, (counts.get(m) || 0) + 1);
  }
  // módulos que estão fora do escopo mas ainda não têm teste ativo continuam na lista (para poder voltar a marcar)
  for (const m of [...excluded, ...(await read(projectId)).registered]) if (!counts.has(m)) counts.set(m, 0);
  return [...counts.entries()].map(([name, count]) => ({ name, count, retest: !excluded.has(name) })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/** Separa o que roda do que fica de fora do reteste. */
export function applyScope<T extends { tc: { module?: string | null } }>(items: T[], excluded: string[]): { run: T[]; skipped: T[] } {
  if (!excluded.length) return { run: [...items], skipped: [] };
  const out = new Set(excluded);
  const run: T[] = [];
  const skipped: T[] = [];
  for (const it of items) (out.has(String(it.tc.module || "Geral")) ? skipped : run).push(it);
  return { run, skipped };
}

export async function loadAliases(projectId: string): Promise<Record<string, string>> {
  return (await read(projectId)).aliases;
}

const cleanName = (x: unknown) => String(x ?? "").replace(/[\[\]]/g, "").trim().slice(0, 60);

/**
 * Renomeia um módulo no projeto: casos, escopo (desmarcados), ligações, cadastrados e o apelido para as próximas rodadas.
 * Se o novo nome já existe, os dois viram um só. Nenhum caso é apagado.
 */
export async function renameModule(projectId: string, from: unknown, to: unknown): Promise<void> {
  const a = cleanName(from);
  const b = cleanName(to);
  if (!a || !b) throw new Error("Informe o nome atual e o novo nome do módulo.");
  if (a === b) return;
  await prisma.testCase.updateMany({ where: { projectId, module: a }, data: { module: b } });
  const cur = await read(projectId);
  const swap = (x: string) => (x === a ? b : x);
  const aliases: Record<string, string> = {};
  for (const [k, v] of Object.entries(cur.aliases)) aliases[k] = v === a ? b : v;
  aliases[a] = b;
  delete aliases[b]; // o novo nome nunca vira apelido de outro
  await write(projectId, {
    ...cur,
    excluded: [...new Set(cur.excluded.map(swap))],
    registered: [...new Set(cur.registered.map(swap))],
    links: cur.links.map((l) => ({ from: swap(l.from), to: swap(l.to) })).filter((l) => l.from !== l.to),
    aliases,
  });
}

/** Exclui um módulo da lista: os casos NÃO são apagados, passam para "Geral". */
export async function deleteModule(projectId: string, name: unknown): Promise<void> {
  const a = cleanName(name);
  if (!a) throw new Error("Informe o módulo.");
  if (a === "Geral") throw new Error("O módulo “Geral” é o padrão e não pode ser excluído.");
  await prisma.testCase.updateMany({ where: { projectId, module: a }, data: { module: "Geral" } });
  const cur = await read(projectId);
  const aliases: Record<string, string> = {};
  for (const [k, v] of Object.entries(cur.aliases)) if (k !== a && v !== a) aliases[k] = v;
  aliases[a] = "Geral";
  await write(projectId, {
    ...cur,
    excluded: cur.excluded.filter((x) => x !== a),
    registered: cur.registered.filter((x) => x !== a),
    links: cur.links.filter((l) => l.from !== a && l.to !== a),
    aliases,
  });
}
