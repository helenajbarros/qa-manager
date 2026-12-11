/**
 * Análise de impacto entre módulos, sem IA: o robô junta o que já sabe do sistema e diz
 * "o módulo X teve alterações e pode ter afetado o módulo Y".
 *
 * O que conta como "alteração": tela nova/removida, item de menu novo/removido, campo novo, ou teste que passou a falhar.
 * Como ele sabe quem depende de quem:
 *  - campo em comum (duas telas de módulos diferentes pedem o mesmo dado, ex.: "cliente");
 *  - navegação (um botão/link de uma tela leva a outro módulo);
 *  - ligações que você ensinou ("mudar Clientes pode afetar Pedidos").
 */
import type { MapPage, Novelties } from "./system-map";
import type { ModuleLink } from "./retest-scope";

export interface ImpactItem {
  changed: string;
  why: string[];
  mayAffect: { module: string; because: string[]; outOfScope: boolean }[];
}

/** Campos genéricos que quase toda tela tem: compartilhar "nome" ou "email" não significa dependência. */
const GENERIC = new Set([
  "nome", "name", "id", "email", "e-mail", "senha", "password", "data", "date", "descricao", "description", "observacao", "observacoes", "obs",
  "status", "buscar", "busca", "search", "pesquisar", "filtro", "filter", "titulo", "title", "tipo", "type", "ativo", "active", "page", "limit", "q", "query",
  "created", "updated", "username", "usuario", "login", "codigo", "cod", "numero", "valor", "quantidade",
]);

export function normField(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(id|cod|codigo) /, "")
    .replace(/ (id|cod|codigo)$/, "")
    .trim();
}

type Reasons = Map<string, Map<string, Set<string>>>;

function link(g: Reasons, a: string, b: string, why: string) {
  if (!a || !b || a === b) return;
  if (!g.has(a)) g.set(a, new Map());
  if (!g.get(a)!.has(b)) g.get(a)!.set(b, new Set());
  g.get(a)!.get(b)!.add(why);
}

export function buildGraph(pages: MapPage[], modOf: (path: string) => string, navEdges: { from: string; to: string }[], manual: ModuleLink[]): Reasons {
  const g: Reasons = new Map();
  // campos em comum
  const byField = new Map<string, Set<string>>();
  for (const p of pages) {
    const m = modOf(p.path);
    for (const f of p.fields) {
      const n = normField(f);
      if (n.length < 3 || GENERIC.has(n)) continue;
      if (!byField.has(n)) byField.set(n, new Set());
      byField.get(n)!.add(m);
    }
  }
  for (const [field, mods] of byField) {
    const list = [...mods];
    for (const a of list) for (const b of list) if (a !== b) link(g, a, b, `compartilham o campo “${field}”`);
  }
  // navegação (nos dois sentidos: quem leva e quem recebe)
  for (const e of navEdges) {
    if (e.from === e.to) continue;
    link(g, e.from, e.to, `${e.from} tem uma ação que leva a ${e.to}`);
    link(g, e.to, e.from, `${e.from} tem uma ação que leva a ${e.to}`);
  }
  // ligações ensinadas (no sentido dito: mudar "from" pode afetar "to")
  for (const l of manual) link(g, l.from, l.to, "você indicou essa ligação");
  return g;
}

/** Módulos com alterações nesta rodada e o motivo. */
export function changedModules(nov: Novelties | null, regressedModules: string[], modOf: (path: string) => string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (m: string, why: string) => {
    if (!out.has(m)) out.set(m, []);
    if (!out.get(m)!.includes(why)) out.get(m)!.push(why);
  };
  if (nov) {
    for (const p of nov.newPages) add(modOf(p), `tela nova ${p}`);
    for (const p of nov.removedPages) add(modOf(p), `tela removida ${p}`);
    for (const f of nov.newFields) add(modOf(f.page), `campo novo “${f.field}”`);
    for (const m of nov.newMenu) { const path = m.split("→")[1]?.trim(); if (path) add(modOf(path), `item de menu novo ${m.split("→")[0].trim()}`); }
    for (const m of nov.removedMenu) { const path = m.split("→")[1]?.trim(); if (path) add(modOf(path), `item de menu removido ${m.split("→")[0].trim()}`); }
  }
  for (const m of regressedModules) add(m, "testes que passavam agora falham");
  return out;
}

export function analyzeImpact(changed: Map<string, string[]>, graph: Reasons, excluded: string[]): ImpactItem[] {
  const out = new Set(excluded);
  const items: ImpactItem[] = [];
  for (const [mod, why] of changed) {
    const neigh = graph.get(mod);
    if (!neigh) continue;
    const mayAffect = [...neigh.entries()]
      // quem também mudou já está sendo testado de perto; o aviso é para os que NÃO mudaram
      .filter(([m]) => !changed.has(m))
      .map(([m, r]) => ({ module: m, because: [...r].slice(0, 3), outOfScope: out.has(m) }))
      .sort((a, b) => a.module.localeCompare(b.module, "pt-BR"));
    if (mayAffect.length) items.push({ changed: mod, why, mayAffect });
  }
  return items.sort((a, b) => a.changed.localeCompare(b.changed, "pt-BR"));
}

export function impactMessage(i: ImpactItem): string {
  const aff = i.mayAffect.map((a) => `${a.module}${a.outOfScope ? " (fora do reteste!)" : ""}`).join(", ");
  return `O módulo “${i.changed}” teve alterações (${i.why.slice(0, 3).join("; ")}) e pode ter afetado: ${aff}.`;
}

/**
 * Escopo efetivo desta rodada: módulos desmarcados que podem ter sido afetados por uma mudança entram no reteste
 * (só nesta rodada; a sua seleção salva não muda).
 */
export function effectiveExcluded(excluded: string[], impact: ImpactItem[], auto: boolean): { excluded: string[]; autoIncluded: { module: string; because: string }[] } {
  if (!auto || !excluded.length) return { excluded, autoIncluded: [] };
  const out = new Set(excluded);
  const autoIncluded: { module: string; because: string }[] = [];
  for (const i of impact)
    for (const a of i.mayAffect)
      if (out.has(a.module) && !autoIncluded.some((x) => x.module === a.module)) autoIncluded.push({ module: a.module, because: i.changed });
  const inc = new Set(autoIncluded.map((a) => a.module));
  return { excluded: excluded.filter((m) => !inc.has(m)), autoIncluded };
}
