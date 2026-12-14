/**
 * Histórico de retestes dentro do bug (sem IA): a cada rodada em que o teste volta a falhar depois de o dev
 * ter corrigido, ou passa depois de uma correção, o bug ganha uma nota datada dizendo o que aconteceu —
 * "mesmo erro" ou "erro diferente" — e com quais outros bugs abertos ele parece relacionado.
 */
export const HISTORY_HEADER = "HISTÓRICO DE RETESTES";
const FOOTER = "— Gerado automaticamente pelo QA Autopilot.";
const MAX_NOTES = 12;

/** Assinatura do erro: tira números, aspas e espaços para comparar "o mesmo erro" entre rodadas. */
export function errorSignature(actual: string | null | undefined): string {
  return String(actual || "")
    .toLowerCase()
    .replace(/https?:\/\/[^\s/]+/g, "")
    .replace(/\d+(?:[.,]\d+)?\s*(?:ms|s|%|px)?/g, "#")
    .replace(/[“”"'`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export type RetestKind = "mesmo" | "novo" | "voltou" | "passou";

/** O erro de agora é o mesmo do bug? (compara as assinaturas) */
export function compareFailure(previous: string | null | undefined, current: string | null | undefined): "mesmo" | "novo" {
  const a = errorSignature(previous);
  const b = errorSignature(current);
  if (!a || !b) return "novo";
  return a === b || a.includes(b) || b.includes(a) ? "mesmo" : "novo";
}

/** Endpoint/código HTTP citado no erro, usado para achar bugs parecidos ("HTTP 500 em /api/x"). */
export function relatedKey(actual: string | null | undefined): string | null {
  const m = String(actual || "").match(/HTTP\s+(\d{3})\s+(?:em\s+)?(?:[A-Z]+\s+)?(\/[^\s,;)]*)/);
  return m ? `${m[1]} ${m[2].split("?")[0]}` : null;
}

export interface RetestNote {
  kind: RetestKind;
  date: Date;
  actual?: string | null;
  previousActual?: string | null;
  /** títulos (ou ids) de outros bugs abertos que parecem ter a mesma causa */
  related?: string[];
  runLabel?: string | null;
}

const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export function retestNoteText(n: RetestNote): string {
  const head = `• ${fmt(n.date)}${n.runLabel ? ` (${n.runLabel})` : ""} — `;
  const actual = clip(String(n.actual || "").replace(/\s+/g, " ").trim(), 300);
  let body: string;
  if (n.kind === "passou") body = "o teste PASSOU no reteste. A correção parece ter funcionado; falta você confirmar e fechar o bug.";
  else if (n.kind === "mesmo") body = `reteste depois da correção: o problema CONTINUA, é o mesmo erro de antes.${actual ? ` Agora: ${actual}` : ""}`;
  else if (n.kind === "novo") body = `reteste depois da correção: o erro anterior não apareceu, mas o teste falhou por OUTRO motivo (novo erro).${actual ? ` Agora: ${actual}` : ""}${n.previousActual ? ` Antes: ${clip(String(n.previousActual).replace(/\s+/g, " ").trim(), 200)}` : ""}`;
  else body = `o teste voltou a falhar.${actual ? ` ${actual}` : ""}`;
  const rel = n.related?.length ? `\n  Possivelmente relacionado a: ${n.related.slice(0, 3).join("; ")}.` : "";
  const human = n.kind === "passou" ? "\n  ⚠ Validação pelo QA humano: confirmar manualmente antes de fechar." : "\n  ⚠ Validação pelo QA humano: reproduzir manualmente para confirmar.";
  return head + body + rel + human;
}

/** Acrescenta a nota ao histórico dentro da descrição (cria a seção na primeira vez, antes do rodapé). */
export function appendHistory(description: string, note: string): string {
  const desc = String(description || "");
  const idx = desc.indexOf(HISTORY_HEADER);
  const footerAt = desc.lastIndexOf(FOOTER);
  if (idx === -1) {
    const section = `${HISTORY_HEADER}\n${note}`;
    if (footerAt === -1) return `${desc}\n\n${section}`;
    return `${desc.slice(0, footerAt).trimEnd()}\n\n${section}\n\n${desc.slice(footerAt)}`;
  }
  const end = footerAt > idx ? footerAt : desc.length;
  const block = desc.slice(idx, end).trimEnd();
  const lines = block.split("\n").slice(1);
  const entries: string[] = [];
  for (const l of lines) {
    if (l.startsWith("• ")) entries.push(l);
    else if (entries.length) entries[entries.length - 1] += `\n${l}`;
  }
  entries.push(note);
  const kept = entries.slice(-MAX_NOTES);
  return `${desc.slice(0, idx)}${HISTORY_HEADER}\n${kept.join("\n")}${footerAt > idx ? `\n\n${desc.slice(footerAt)}` : ""}`;
}
