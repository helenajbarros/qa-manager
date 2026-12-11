import type { KnowledgeData } from "./knowledge-doc.service";

/**
 * Transforma o que o robô aprendeu em textos curtos para o chat de ajuda do QA Manager.
 * Cada texto tem limite de tamanho (o QA Manager recusa mais de 20 mil caracteres) e um título fixo:
 * enviar de novo SUBSTITUI o texto anterior, não duplica.
 * Só regras, campos, telas e casos: nada de senha, token ou dado de pessoa. O QA Manager ainda mascara segredos ao receber.
 */
export interface KnowledgePayload { title: string; content: string }

export const MAX_PAYLOAD = 19000;

function fit(lines: string[], note: (left: number) => string): string {
  const out: string[] = [];
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    if (size + lines[i].length + 1 > MAX_PAYLOAD - 120) { out.push(note(lines.length - i)); break; }
    out.push(lines[i]);
    size += lines[i].length + 1;
  }
  return out.join("\n");
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export function buildKnowledgePayloads(k: KnowledgeData): KnowledgePayload[] {
  const name = clip(k.project.name, 60);
  const items: KnowledgePayload[] = [];

  const a: string[] = [];
  if (k.project.baseUrl) a.push(`Sistema testado: ${k.project.baseUrl}`);
  if (k.rules.length) { a.push("REGRAS DE NEGÓCIO que o robô aprendeu:"); k.rules.forEach((r, i) => a.push(`${i + 1}. ${r}`)); }
  if (k.fields.length) {
    a.push("CAMPOS E VALORES ACEITOS:");
    for (const f of k.fields) a.push(`- ${f.key} (${f.type}): válidos ${f.valid.slice(0, 5).join(", ") || "—"}; inválidos ${f.invalid.slice(0, 5).join(", ") || "—"}`);
  }
  if (k.publicPaths.length) { a.push("TELAS PÚBLICAS (abrem sem login):"); k.publicPaths.forEach((p) => a.push(`- ${p}`)); }
  if (k.ignored.length) { a.push("PONTOS AVALIADOS COMO FALSO ALARME (o robô não reporta):"); k.ignored.forEach((i) => a.push(`- ${i}`)); }
  if (a.length > (k.project.baseUrl ? 1 : 0)) {
    items.push({ title: `Entendimento do robô — ${name}`, content: fit(a, (n) => `(… mais ${n} linha(s) não couberam)`) });
  }

  if (k.cases.length) {
    const c: string[] = [`CASOS DE TESTE do robô (${k.cases.length}):`];
    for (const t of k.cases) {
      c.push(`- [${t.module}] ${t.title}`);
      t.steps.slice(0, 6).forEach((s, i) => c.push(`   ${i + 1}. ${s.action}${s.expected ? ` → esperado: ${s.expected}` : ""}`));
    }
    items.push({ title: `Casos de teste do robô — ${name}`, content: fit(c, (n) => `(… mais ${n} linha(s) de casos não couberam)`) });
  }
  return items;
}
