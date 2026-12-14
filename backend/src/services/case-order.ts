/**
 * Ordem de execução por dependência: o que cria uma coisa (cadastrar startup, criar edital…) roda antes
 * do que usa essa coisa (vincular, inscrever, editar, avaliar…). Heurística determinística sobre os textos dos casos.
 */
export interface OrderCase {
  title: string;
  preconditions?: string | null;
  steps?: unknown;
}

const plain = (t: string) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const CREATE = /\b(?:pre-?cadastrar|cadastrar|cadastro de|criar|crie|adicionar|incluir|novo|nova)\s+(?:um\s+|uma\s+|novo\s+|nova\s+|o\s+|a\s+)?([a-z]{4,})/;
const STOP = new Set(["dados", "campo", "campos", "etapa", "etapas", "passo", "passos", "valido", "validos", "valida", "validas", "modal", "tela", "botao", "link", "senha", "teste", "fluxo", "item", "itens", "registro", "cenario", "mensagem", "conta"]);

const stem = (w: string) => w.replace(/(oes|aes|ais|eis|ns|s)$/, (m) => (m === "oes" || m === "aes" ? "ao" : m === "ais" ? "al" : m === "eis" ? "el" : m === "ns" ? "m" : ""));

function textOf(c: OrderCase): string {
  const steps = Array.isArray(c.steps) ? (c.steps as any[]).map((s) => `${s?.action || ""} ${s?.expected || ""}`).join(" ") : "";
  return plain(`${c.title} ${c.preconditions || ""} ${steps}`);
}

/** entidade que o caso CRIA (pelo título), ou null */
export function createdEntity(c: OrderCase): string | null {
  const m = plain(c.title).match(CREATE);
  if (!m) return null;
  const e = stem(m[1]);
  return STOP.has(m[1]) || STOP.has(e) ? null : e;
}

export function orderLevels(cases: OrderCase[]): { levels: number[]; deps: { caso: string; precisa: string }[] } {
  const texts = cases.map(textOf);
  const creates = cases.map(createdEntity);
  const creators = new Map<string, number[]>();
  creates.forEach((e, i) => { if (e) creators.set(e, [...(creators.get(e) || []), i]); });
  const needs: Set<number>[] = cases.map(() => new Set<number>());
  const deps: { caso: string; precisa: string }[] = [];
  for (const [ent, idxs] of creators) {
    const re = new RegExp(`\\b${ent}(?:s|es)?\\b|\\b${ent.replace(/ao$/, "oes")}\\b`);
    cases.forEach((c, i) => {
      if (creates[i] === ent || !re.test(texts[i])) return;
      // quem só CRIA outra coisa e apenas cita esta no texto não depende dela, a menos que a pré-condição peça
      const pre = plain(String(c.preconditions || ""));
      // "exige/requer/precisa de startup associada" = dependência explícita, mesmo em quem cria outra coisa;
      // "não pede/não exige startup" = não depende
      const t = plain(c.title);
      const neg = new RegExp(`(?:nao|sem)\\s+(?:pede|exige|requer|precisa(?:\\s+de)?|necessita)\\b[^.]*\\b${ent}`).test(t);
      const explicit = new RegExp(`(?:exige|requer|precisa(?:\\s+de)?|necessita(?:\\s+de)?|depende\\s+de)\\s+(?:uma?\\s+|o\\s+|a\\s+)?${ent}`).test(t);
      if (neg) return;
      if (creates[i] && !re.test(pre) && !explicit) return;
      for (const j of idxs) if (j !== i) needs[i].add(j);
      deps.push({ caso: c.title, precisa: `criar ${ent}` });
    });
  }
  // níveis por ordenação topológica (ciclos: o que sobrar fica no último nível)
  const level = cases.map(() => 0);
  for (let pass = 0; pass < cases.length; pass++) {
    let changed = false;
    cases.forEach((_, i) => needs[i].forEach((j) => { if (level[i] < level[j] + 1 && level[j] < cases.length) { level[i] = level[j] + 1; changed = true; } }));
    if (!changed) break;
  }
  const max = Math.min(5, cases.length);
  return { levels: level.map((l) => Math.min(l, max)), deps };
}
