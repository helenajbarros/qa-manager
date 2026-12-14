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

/** O que a última rodada concluída do robô encontrou (só contagens, títulos de teste e o mapa de telas). */
export interface RunFacts {
  at: Date | string;
  pagesFound: number;
  totalTests: number;
  passed: number;
  failed: number;
  failedTests: { title: string; module: string }[];
  map?: { pages: { path: string; title: string; fields: string[] }[]; menu: string[] } | null;
}

const pct = (n: number, d: number) => (d ? (Math.round((n / d) * 1000) / 10).toString().replace(".", ",") : "0") + "%";
const day = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR");

export function buildKnowledgePayloads(k: KnowledgeData, run?: RunFacts | null): KnowledgePayload[] {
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

  if (run?.map && Array.isArray(run.map.pages) && run.map.pages.length) {
    const m: string[] = [`MAPA DO SISTEMA (visto pelo robô em ${day(run.at)}): ${run.map.pages.length} tela(s).`];
    for (const p of run.map.pages) m.push(`- ${p.path}${p.title ? ` — ${p.title}` : ""}${p.fields?.length ? ` | campos: ${p.fields.slice(0, 12).join(", ")}` : ""}`);
    if (run.map.menu?.length) { m.push("ITENS DE MENU:"); run.map.menu.forEach((x) => m.push(`- ${x}`)); }
    items.push({ title: `Mapa de telas do robô — ${name}`, content: fit(m, (n) => `(… mais ${n} linha(s) não couberam)`) });
  }

  if (run && run.totalTests > 0) {
    const r: string[] = [
      `ÚLTIMA RODADA do robô (${day(run.at)}): ${run.totalTests} teste(s), ${run.passed} passaram (${pct(run.passed, run.totalTests)}), ${run.failed} falharam (${pct(run.failed, run.totalTests)}). Telas encontradas: ${run.pagesFound}.`,
    ];
    if (run.failedTests.length) { r.push("TESTES QUE FALHARAM:"); run.failedTests.forEach((t) => r.push(`- [${t.module || "Geral"}] ${t.title}`)); }
    items.push({ title: `Última rodada do robô — ${name}`, content: fit(r, (n) => `(… mais ${n} falha(s) não couberam)`) });
  }
  return items;
}
