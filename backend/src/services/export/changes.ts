import { createHash } from "crypto";

/**
 * "O que há de novo" entre uma exportação e a anterior: testes novos, testes cujo código mudou e testes que saíram.
 * Serve para o QA humano não perder o que o robô criou ou ajustou a cada rodada (vai no README e no NOVIDADES.md).
 * Funções puras; quem guarda o estado é project-export.service.
 */
export interface ChangeEntry {
  /** ISO */
  at: string;
  /** primeira exportação do projeto (não lista os testes, só o total) */
  first: boolean;
  total: number;
  added: string[];
  changed: string[];
  removed: string[];
}

export interface ChangeState {
  /** chave do teste → hash do código */
  cases: Record<string, string>;
  /** chave do teste → nome legível (para mostrar o que saiu) */
  titles: Record<string, string>;
  /** mais recente primeiro */
  history: ChangeEntry[];
}

export interface CaseLike {
  title: string;
  module?: string | null;
  script: string;
}

const MAX_LIST = 200;
export const MAX_HISTORY = 10;

const hashOf = (s: string): string => createHash("sha1").update(String(s || "").replace(/\s+/g, " ").trim()).digest("hex").slice(0, 12);
const labelOf = (c: CaseLike): string => `${c.module || "Geral"} › ${c.title}`;

/** Chave estável por teste (títulos repetidos ganham #2, #3…). */
export function signatures(cases: CaseLike[]): { key: string; label: string; hash: string }[] {
  const seen = new Map<string, number>();
  return cases.map((c) => {
    const base = labelOf(c);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { key: n > 1 ? `${base} #${n}` : base, label: n > 1 ? `${base} #${n}` : base, hash: hashOf(c.script) };
  });
}

/** Compara com o estado anterior. `entry` é null quando nada mudou (e o estado volta igual). */
export function diffState(prev: ChangeState | null, cases: CaseLike[], now = new Date().toISOString()): { state: ChangeState; entry: ChangeEntry | null } {
  const sigs = signatures(cases);
  const cur: Record<string, string> = {};
  const titles: Record<string, string> = {};
  for (const s of sigs) {
    cur[s.key] = s.hash;
    titles[s.key] = s.label;
  }
  if (!prev) {
    const entry: ChangeEntry = { at: now, first: true, total: sigs.length, added: [], changed: [], removed: [] };
    return { state: { cases: cur, titles, history: [entry] }, entry };
  }
  const added = sigs.filter((s) => !(s.key in prev.cases)).map((s) => s.label);
  const changed = sigs.filter((s) => s.key in prev.cases && prev.cases[s.key] !== s.hash).map((s) => s.label);
  const removed = Object.keys(prev.cases).filter((k) => !(k in cur)).map((k) => prev.titles?.[k] || k);
  if (!added.length && !changed.length && !removed.length) return { state: { ...prev, cases: cur, titles }, entry: null };
  const entry: ChangeEntry = { at: now, first: false, total: sigs.length, added: added.slice(0, MAX_LIST), changed: changed.slice(0, MAX_LIST), removed: removed.slice(0, MAX_LIST) };
  return { state: { cases: cur, titles, history: [entry, ...(prev.history || [])].slice(0, MAX_HISTORY) }, entry };
}

/** Só o resumo (sem gravar): usado no painel de exportação. */
export function summarize(prev: ChangeState | null, cases: CaseLike[]): { first: boolean; added: number; changed: number; removed: number; total: number } {
  const { entry } = diffState(prev, cases);
  const total = cases.length;
  if (!prev) return { first: true, added: 0, changed: 0, removed: 0, total };
  return { first: false, added: entry?.added.length || 0, changed: entry?.changed.length || 0, removed: entry?.removed.length || 0, total };
}

const TXT = {
  pt: {
    title: "Novidades desta exportação",
    hist: "Histórico de novidades",
    first: (n: number) => `Primeira exportação: ${n} teste(s).`,
    none: "Nenhuma mudança nos testes desde a exportação anterior.",
    added: "Testes novos",
    changed: "Testes cujo código mudou",
    removed: "Testes que saíram",
    warn: "Se você editou algum teste à mão, revise os \"alterados\" antes de sobrescrever.",
    more: (n: number) => `… e mais ${n}`,
    total: (n: number) => `Total agora: ${n} teste(s).`,
  },
  en: {
    title: "What's new in this export",
    hist: "History of changes",
    first: (n: number) => `First export: ${n} test(s).`,
    none: "No changes in the tests since the previous export.",
    added: "New tests",
    changed: "Tests whose code changed",
    removed: "Tests that were removed",
    warn: "If you edited any test by hand, review the \"changed\" ones before overwriting.",
    more: (n: number) => `… and ${n} more`,
    total: (n: number) => `Total now: ${n} test(s).`,
  },
};

function when(iso: string, lang: "pt" | "en"): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString(lang === "en" ? "en-US" : "pt-BR");
}

function listBlock(label: string, items: string[], lang: "pt" | "en", limit: number): string {
  if (!items.length) return "";
  const T = TXT[lang];
  const shown = items.slice(0, limit).map((x) => `- ${x}`);
  if (items.length > limit) shown.push(`- ${T.more(items.length - limit)}`);
  return `**${label} (${items.length})**\n\n${shown.join("\n")}\n\n`;
}

/** Um bloco de novidades (uma exportação). */
export function entryMarkdown(e: ChangeEntry, lang: "pt" | "en", limit = 40, heading = "###"): string {
  const T = TXT[lang];
  const head = `${heading} ${when(e.at, lang)}\n\n`;
  if (e.first) return `${head}${T.first(e.total)}\n\n`;
  return `${head}${listBlock(T.added, e.added, lang, limit)}${listBlock(T.changed, e.changed, lang, limit)}${listBlock(T.removed, e.removed, lang, limit)}${T.total(e.total)}\n\n`;
}

/** Seção do README: só a exportação mais recente + aviso. */
export function readmeSection(history: ChangeEntry[] | undefined, lang: "pt" | "en"): string {
  if (!history?.length) return "";
  const T = TXT[lang];
  const e = history[0];
  const body = e.first || e.added.length || e.changed.length || e.removed.length ? entryMarkdown(e, lang, 25, "###") : `${T.none}\n\n`;
  return `## ${T.title}\n\n${body}${e.changed.length ? `> ${T.warn}\n\n` : ""}${history.length > 1 ? `${lang === "en" ? "Earlier exports: see" : "Exportações anteriores: veja"} \`NOVIDADES.md\`.\n\n` : ""}`;
}

/** NOVIDADES.md: histórico das últimas exportações. */
export function historyDoc(history: ChangeEntry[], lang: "pt" | "en"): string {
  const T = TXT[lang];
  const real = history.filter((e) => e.first || e.added.length || e.changed.length || e.removed.length);
  return `# ${T.hist}\n\n${real.map((e) => entryMarkdown(e, lang, 100, "##")).join("")}`;
}
