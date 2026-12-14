import type { Measure } from "./screen-measure";

/**
 * Rascunho da "nota de investigação": o que foi medido na tela, como, e onde o valor diverge.
 * Neutra: serve para qualquer sistema de chamados, e-mail ou conversa — é só texto em Markdown, sem nada específico de um sistema.
 * O robô NÃO consulta banco de dados: a seção de dados externos é só um espaço para a pessoa preencher.
 */
export interface NoteBug {
  id: string;
  title: string;
  actualResult?: string | null;
  environment?: string | null;
  createdAt?: Date | string | null;
}

export interface NoteInput {
  bug: NoteBug;
  testTitle?: string | null;
  measure?: Measure | null;
  now?: Date;
}

const clipLine = (s: string, n: number) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

const esc = (s: string) => String(s).replace(/\|/g, "\\|");

/** Tabela dos itens decodificados (passo + campos). */
function table(m: Measure): string {
  const keys: string[] = [];
  for (const d of m.decoded) for (const k of Object.keys(d.fields)) if (!keys.includes(k) && keys.length < 6) keys.push(k);
  const head = ["Item", ...keys];
  const rows = m.decoded.slice(0, 30).map((d) => [esc(d.label || d.where), ...keys.map((k) => esc(d.fields[k] ?? "—"))]);
  return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
}

export function buildInvestigationNote(i: NoteInput): string {
  const m = i.measure || null;
  const when = (i.now || new Date()).toLocaleDateString("pt-BR");
  const lines: string[] = [];
  lines.push(`# Nota de investigação — ${clipLine(i.bug.title, 140)}`);
  lines.push("");
  lines.push(`Rascunho gerado pelo QA Autopilot em ${when}. Revise, complete o que está entre \`<>\` e cole onde precisar (chamado, e-mail ou conversa). Os valores abaixo foram lidos pelo robô durante a execução; confirme no sistema antes de concluir.`);
  lines.push("");
  lines.push("## 1. Cabeçalho");
  lines.push("");
  lines.push(`- Sistema / ambiente: ${i.bug.environment || "<preencher>"}`);
  if (i.testTitle) lines.push(`- Caso de teste: ${clipLine(i.testTitle, 140)}`);
  lines.push(`- Bug no QA Autopilot: #${String(i.bug.id).slice(0, 8)}`);
  if (i.bug.actualResult) lines.push(`- O que o robô viu: ${clipLine(i.bug.actualResult, 240)}`);
  lines.push("- Serviço / módulo: <preencher>");
  lines.push("- Protocolos ou registros usados no teste: <preencher>");
  lines.push("");
  lines.push("## 2. Perguntas a responder");
  lines.push("");
  lines.push("Cole aqui as perguntas de quem pediu a medição e responda **na mesma ordem**, numerando. Se algo pedido não existe (uma chamada que a tela não faz, por exemplo), diga isso e mostre onde achou o dado equivalente.");
  lines.push("");
  lines.push("### Pergunta 1: <cole a pergunta>");
  lines.push("");
  if (m && m.decoded.length) {
    lines.push("Valores medidos (parâmetros que a tela recebeu, decodificados de base64):");
    lines.push("");
    lines.push(table(m));
  } else {
    lines.push("Valores medidos: <preencher> (o robô não encontrou parâmetros em base64 nesta execução).");
  }
  lines.push("");
  lines.push("### Pergunta 2: <cole a pergunta>");
  lines.push("");
  lines.push("Valores medidos: <preencher>");
  lines.push("");
  lines.push("## 3. Método");
  lines.push("");
  if (m && m.calls.length) {
    lines.push("Chamadas de dados vistas pelo robô durante a execução:");
    lines.push("");
    for (const c of m.calls.slice(0, 25)) lines.push(`- ${c.method} ${clipLine(c.path, 110)} → ${c.status}`);
    lines.push("");
    lines.push("Se uma chamada esperada não está nesta lista, anote \"chamada X não é feita pela tela\" e tire print do filtro vazio na aba Network.");
  } else {
    lines.push("Nenhuma chamada de dados foi registrada nesta execução: <descreva como mediu>.");
  }
  if (m && m.decoded.length) {
    lines.push("");
    lines.push("Como foi decodificado (texto que começa com `eyJ` é JSON em base64):");
    lines.push("");
    const seen = new Set<string>();
    for (const d of m.decoded) {
      const k = `${d.call}|${d.where.replace(/\[\d+\]/g, "[]")}`;
      if (seen.has(k) || seen.size >= 8) continue;
      seen.add(k);
      lines.push(`- \`${d.where.replace(/\[\d+\]/g, "[]")}\` em \`${d.call}\`: último trecho do valor, base64 → JSON.`);
    }
  }
  lines.push("");
  lines.push("## 4. Dados do banco ou de outra fonte");
  lines.push("");
  lines.push("O robô não consulta banco nem outros sistemas. Se você tiver acesso, rode só consultas de leitura e cole aqui o que confirma ou contraria o que a tela recebeu.");
  lines.push("");
  lines.push("- Consulta ou fonte usada: <preencher>");
  lines.push("- Resultado: <preencher>");
  lines.push("");
  lines.push("## 5. Conclusão");
  lines.push("");
  if (m && m.changes.length) {
    lines.push("Valores que **mudam de um passo para o outro** (podem indicar o ponto da divergência):");
    lines.push("");
    for (const c of m.changes.slice(0, 6)) {
      lines.push(`- \`${c.key}\`: ${c.from} → ${c.to}${c.fromLabel || c.toLabel ? ` (de “${c.fromLabel || "?"}” para “${c.toLabel || "?"}”)` : ""}`);
    }
    lines.push("");
  }
  lines.push("- Hipótese 1: <descrever> — confirma / não confirma");
  lines.push("- Hipótese 2: <descrever> — confirma / não confirma");
  lines.push(`- Ponto exato onde o valor diverge: ${m && m.changes.length ? "ver a lista acima; confirme se a mudança faz sentido" : "<preencher>"}`);
  lines.push("");
  lines.push("## Evidências a anexar");
  lines.push("");
  lines.push("- [ ] Print da resposta (Response) de cada chamada citada");
  lines.push("- [ ] Print do Console com a tabela decodificada");
  lines.push("- [ ] Print do filtro vazio, se alguma chamada não existe");
  lines.push("- [ ] Resultado das consultas, se houver");
  lines.push("");
  return lines.join("\n");
}
