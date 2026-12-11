import type { ProjectContext } from "./projectKnowledgeService";

const norm = (s: string) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(w => w.length > 2);
const STOP = new Set(["como", "para", "que", "uma", "um", "com", "dos", "das", "nao", "meu", "minha", "onde", "quando", "qual", "quais", "tem", "ter", "sobre", "projeto", "deste", "desse", "esse", "essa", "isso", "mais", "ver", "foi", "sao", "esta", "aprendeu", "robo"]);

const PROJECT_WORDS = ["rodada do robo", "ultima rodada", "mapa do sistema", "telas mapeadas", "mapeou", "ciclo", "ciclos", "taxa de erro", "taxa de falha", "porcentagem", "percentual", "que projeto", "qual projeto", "o que e o projeto", "o que e este projeto", "o que e esse projeto", "sobre o projeto", "sobre este projeto", "sobre esse projeto", "resumo do projeto", "modulo", "modulos", "casos de teste", "quantos", "quantas", "aprendeu", "aprendizado", "entendimento", "ambiente", "ambientes", "robo aprendeu", "ia aprendeu", "o que cobre", "cobertura"];

/** a pergunta é sobre o projeto (e não sobre como usar o sistema)? */
export function looksLikeProjectQuestion(question: string, ctx: ProjectContext): boolean {
  const q = norm(question);
  if (PROJECT_WORDS.some(w => q.includes(w))) return true;
  if (ctx.name && q.includes(norm(ctx.name))) return true;
  return ctx.modules.some(m => m.name.length > 2 && q.includes(norm(m.name)));
}


const EXEC_LABEL: Record<string, string> = { passed: "passaram", failed: "falharam", blocked: "bloqueadas", not_executed: "não executadas", skipped: "puladas" };
const pct = (n: number, d: number) => (d ? (Math.round((n / d) * 1000) / 10).toString().replace(".", ",") : "0") + "%";

/** Resumo de um ciclo. "Erro" = execuções com status falhou. Mostra a taxa sobre o total e sobre o que já foi executado. */
export function cycleSummary(c: { name: string; status: string; counts: Record<string, number> }): string {
  const total = Object.values(c.counts).reduce((a, b) => a + b, 0);
  if (!total) return `O ciclo "${c.name}" ainda não tem execuções.`;
  const executed = total - (c.counts.not_executed || 0);
  const failed = c.counts.failed || 0;
  const order = ["passed", "failed", "blocked", "not_executed", "skipped"];
  const detail = [...order, ...Object.keys(c.counts).filter(k => !order.includes(k))]
    .filter(k => c.counts[k]).map(k => `${c.counts[k]} ${EXEC_LABEL[k] || k} (${pct(c.counts[k], total)})`).join(", ");
  let out = `Ciclo "${c.name}"${c.status ? ` (${c.status})` : ""}: ${total} execução(ões): ${detail}.\n`;
  out += `Taxa de erro (falhou): ${pct(failed, total)} do total`;
  out += executed && executed !== total ? ` e ${pct(failed, executed)} do que já foi executado (${executed}).` : ".";
  return out;
}

const STATUS_LABEL: Record<string, string> = { open: "abertos", in_progress: "em andamento", in_review: "em revisão", fixed: "corrigidos", closed: "fechados" };

function snippet(text: string, qWords: string[], max = 700): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const n = norm(t);
  let at = 0;
  for (const w of qWords) { const i = n.indexOf(w); if (i > 0) { at = Math.max(0, i - 120); break; } }
  return (at > 0 ? "…" : "") + t.slice(at, at + max) + "…";
}

/** Resposta SEM IA, só com a estrutura do projeto e o conhecimento guardado. */
export function projectSummary(ctx: ProjectContext): string {
  const cases = ctx.modules.reduce((a, m) => a + m.total, 0);
  const bugs = Object.values(ctx.bugCounts).reduce((a, b) => a + b, 0);
  const l = [`Projeto ${ctx.name}.`];
  if (ctx.description && ctx.description.trim()) l.push(ctx.description.trim().slice(0, 500));
  l.push(`Tem ${ctx.modules.length} módulo(s), ${cases} caso(s) de teste e ${bugs} bug(s) registrado(s).`);
  if (ctx.modules.length) l.push(`Módulos: ${ctx.modules.map(m => m.name).join(", ")}.`);
  if (ctx.environments.length) l.push(`Ambientes: ${ctx.environments.join(", ")}.`);
  l.push(ctx.knowledge.length ? `Há ${ctx.knowledge.length} texto(s) de conhecimento guardado(s); pergunte "o que o robô aprendeu".` : "Ainda não há conhecimento do robô guardado para este projeto.");
  return l.join("\n");
}

export function answerLocal(ctx: ProjectContext, question: string): { answer: string; sources: string[]; found: boolean } {
  const q = norm(question);
  const qWords = words(question).filter(w => !STOP.has(w));
  const sources: string[] = [];
  const parts: string[] = [];

  // 1) o que o robô/IA aprendeu
  if (/(aprend|entendimento|robo|\bia\b|conhecimento|rodada|mapa do sistema|mapeou|telas mapeadas)/.test(q)) {
    if (!ctx.knowledge.length) {
      parts.push("Ainda não há conhecimento do robô guardado para este projeto. Ele chega quando o Autopilot envia o entendimento do sistema ao QA Manager.");
    } else {
      const scored = ctx.knowledge.map(k => {
        const body = norm(k.title + " " + k.content);
        return { k, s: qWords.reduce((a, w) => a + (body.includes(w) ? 1 : 0), 0) };
      }).sort((a, b) => b.s - a.s).slice(0, 2);
      for (const { k } of scored) { parts.push(`${k.title} (${k.source === "autopilot" ? "robô" : "manual"}):\n${snippet(k.content, qWords)}`); sources.push(k.title); }
    }
  }

  // 2b) ciclos de teste (resultado das execuções)
  if (/(ciclo|execucao|execucoes|taxa de (erro|falha|sucesso)|porcentagem|percentual)/.test(q)) {
    sources.push("Ciclos de teste");
    if (!ctx.cycles.length) parts.push("Este projeto ainda não tem ciclos de teste.");
    else {
      const named = ctx.cycles.find(c => c.name.length > 2 && q.includes(norm(c.name)));
      if (named) parts.push(cycleSummary(named));
      else if (/(ciclos|todos|ultimos|historico|compar)/.test(q)) parts.push("Últimos ciclos (do mais recente ao mais antigo):\n" + ctx.cycles.map(c => cycleSummary(c)).join("\n\n"));
      else parts.push("Último ciclo criado:\n" + cycleSummary(ctx.cycles[0]));
    }
  }

  // 2) módulo citado: lista os casos
  const mod = ctx.modules.find(m => m.name.length > 2 && q.includes(norm(m.name)));
  if (mod) {
    sources.push(`Módulo ${mod.name}`);
    parts.push(mod.total
      ? `O módulo ${mod.name} tem ${mod.total} caso(s) de teste${mod.total > mod.cases.length ? ` (mostrando ${mod.cases.length})` : ""}:\n- ${mod.cases.join("\n- ")}`
      : `O módulo ${mod.name} ainda não tem casos de teste.`);
  }

  // 3) lista de módulos
  if (!mod && /(modulo)/.test(q)) {
    sources.push("Módulos do projeto");
    parts.push(ctx.modules.length
      ? `Módulos do projeto ${ctx.name}:\n- ${ctx.modules.map(m => `${m.name} (${m.total} caso(s))`).join("\n- ")}`
      : "Este projeto ainda não tem módulos.");
  }

  // 4) bugs: só contagens
  if (/(bug|defeito)/.test(q)) {
    sources.push("Resumo de bugs");
    const total = Object.values(ctx.bugCounts).reduce((a, b) => a + b, 0);
    parts.push(total
      ? `Bugs do projeto: ${total} no total. ` + Object.entries(ctx.bugCounts).map(([s, n]) => `${n} ${STATUS_LABEL[s] || s}`).join(", ") + ".\nPor privacidade, o chat não lê o título nem a descrição dos bugs: veja os detalhes na tela Bugs."
      : "Este projeto ainda não tem bugs.");
  }

  // 5) ambientes
  if (/(ambiente)/.test(q) && ctx.environments.length) {
    sources.push("Ambientes");
    parts.push(`Ambientes cadastrados: ${ctx.environments.join(", ")}.`);
  }

  // 6) "que projeto é…", "sobre o projeto…": resumo (vence a busca solta nos textos)
  if (!parts.length && /(que projeto|qual projeto|o que e (o |este |esse )?projeto|sobre (o|este|esse) projeto|resumo|descri)/.test(q)) {
    return { answer: projectSummary(ctx), sources: [`Projeto ${ctx.name}`], found: true };
  }

  // 7) nada específico: busca nos casos e no conhecimento
  if (!parts.length) {
    const hitsCases: string[] = [];
    for (const m of ctx.modules) for (const c of m.cases) {
      const n = norm(c);
      if (qWords.some(w => n.includes(w))) hitsCases.push(`${c} (módulo ${m.name})`);
    }
    if (hitsCases.length) { sources.push("Casos de teste"); parts.push(`Casos de teste relacionados:\n- ${hitsCases.slice(0, 10).join("\n- ")}`); }
    for (const k of ctx.knowledge) {
      const body = norm(k.title + " " + k.content);
      if (qWords.some(w => body.includes(w))) { parts.push(`${k.title}:\n${snippet(k.content, qWords)}`); sources.push(k.title); break; }
    }
  }

  if (!parts.length && ctx.name && q.includes(norm(ctx.name))) {
    return { answer: projectSummary(ctx), sources: [`Projeto ${ctx.name}`], found: true };
  }

  if (!parts.length) {
    return { answer: `Não encontrei isso nos dados do projeto ${ctx.name}. Tente perguntar pelo nome de um módulo, por "bugs do projeto" ou por "o que o robô aprendeu".`, sources: [], found: false };
  }
  return { answer: parts.join("\n\n"), sources, found: true };
}

const CAP_KNOWLEDGE_EACH = 3000;
const CAP_KNOWLEDGE_TOTAL = 12000;

/** Texto de contexto enviado à IA (só quando o admin liga o interruptor). Estrutura apenas, sem bugs. */
export function contextForAi(ctx: ProjectContext): string {
  const lines: string[] = [`PROJETO: ${ctx.name}`];
  if (ctx.description) lines.push(`Descrição: ${ctx.description.slice(0, 500)}`);
  lines.push("MÓDULOS E CASOS DE TESTE:");
  for (const m of ctx.modules) lines.push(`- ${m.name} (${m.total} casos)${m.cases.length ? ": " + m.cases.join("; ") : ""}`);
  if (ctx.cycles.length) {
    lines.push("CICLOS DE TESTE (mais recente primeiro; erro = execuções com status falhou):");
    for (const c of ctx.cycles) lines.push(`- ${c.name} [${c.status}]: ` + (Object.entries(c.counts).map(([k, n]) => `${n} ${k}`).join(", ") || "sem execuções"));
  }
  const total = Object.values(ctx.bugCounts).reduce((a, b) => a + b, 0);
  lines.push(`BUGS (apenas contagem): ${total} no total` + (total ? " — " + Object.entries(ctx.bugCounts).map(([s, n]) => `${n} ${STATUS_LABEL[s] || s}`).join(", ") : ""));
  if (ctx.environments.length) lines.push(`AMBIENTES: ${ctx.environments.join(", ")}`);
  let used = 0;
  for (const k of ctx.knowledge) {
    if (used >= CAP_KNOWLEDGE_TOTAL) break;
    const c = k.content.slice(0, Math.min(CAP_KNOWLEDGE_EACH, CAP_KNOWLEDGE_TOTAL - used));
    used += c.length;
    lines.push(`CONHECIMENTO (${k.source === "autopilot" ? "robô" : "manual"}) — ${k.title}:\n${c}`);
  }
  return lines.join("\n");
}
