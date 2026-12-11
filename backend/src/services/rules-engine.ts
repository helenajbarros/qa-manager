import type { Smell } from "./screen-smells";

/**
 * Regras de negócio simples verificadas SEM IA: "desconto máximo é 10%", "taxa mínima de R$ 5,00".
 * Procura na tela o rótulo da regra seguido de um número da mesma unidade e compara com o limite.
 * Regras que não seguem esse molde continuam valendo, mas só a IA (se houver) consegue usá-las.
 */
export interface ParsedRule {
  subject: string;
  kind: "max" | "min";
  limit: number;
  unit: "%" | "R$" | "";
  text: string;
}

const NUM = "(\\d{1,3}(?:\\.\\d{3})*(?:,\\d+)?|\\d+(?:[.,]\\d+)?)";
const toNum = (s: string) => (s.includes(",") ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s));

export function parseRule(text: string): ParsedRule | null {
  const t = text.trim().replace(/^(?:regra|lembre(?:-se)?|lembra|anote|anota|saiba)\s*(?:que|:|-)?\s*/i, "");
  const re = new RegExp(`^(.{3,60}?)\\s+(?:m[aá]xim[oa]|no m[aá]ximo|at[eé]|n[aã]o pode (?:passar|ser maior) (?:de|que))\\s*(?:[eé]|de|:)?\\s*(R\\$)?\\s*${NUM}\\s*(%|por ?cento|reais)?`, "i");
  const reMin = new RegExp(`^(.{3,60}?)\\s+(?:m[ií]nim[oa]|no m[ií]nimo|n[aã]o pode (?:ser menor) (?:de|que))\\s*(?:[eé]|de|:)?\\s*(R\\$)?\\s*${NUM}\\s*(%|por ?cento|reais)?`, "i");
  for (const [r, kind] of [[re, "max"], [reMin, "min"]] as const) {
    const m = t.match(r);
    if (m) {
      const unit = m[2] ? "R$" : m[4] ? (/%|por/i.test(m[4]) ? "%" : "R$") : "";
      return { subject: m[1].replace(/^(o|a|os|as)\s+/i, "").trim(), kind, limit: toNum(m[3]), unit, text: t };
    }
  }
  return null;
}

export function checkRules(pageText: string, rules: string[]): Smell[] {
  const out: Smell[] = [];
  const text = pageText.slice(0, 20000);
  for (const raw of rules) {
    const rule = parseRule(raw);
    if (!rule || Number.isNaN(rule.limit)) continue;
    const subj = rule.subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const unit = rule.unit === "%" ? "\\s*%" : rule.unit === "R$" ? "" : "";
    const money = rule.unit === "R$" ? "R\\$\\s*" : "";
    const re = new RegExp(`${subj}[^\\n\\d%R$]{0,25}${money}${NUM}${unit}`, "ig");
    for (const m of text.matchAll(re)) {
      const v = toNum(m[1]);
      const bad = rule.kind === "max" ? v > rule.limit : v < rule.limit;
      if (bad) {
        out.push({ kind: "regra", severity: "alto", message: `Regra violada: "${rule.text}" — a tela mostra ${rule.subject} ${m[1]}${rule.unit === "%" ? "%" : ""}.`, evidence: m[0].replace(/\s+/g, " ").slice(0, 120) });
        break;
      }
    }
  }
  return out;
}
