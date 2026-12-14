/**
 * Importa um documento de casos de teste já escrito (no padrão que você
 * usa: "## CT-XXX — Título", "**Passos:**" numerados, "**Resultado
 * esperado:**") e transforma cada seção em um caso de teste estruturado
 * de verdade — sem IA, é parsing direto do texto. Feito pra documentos
 * como um plano de teste inteiro escrito à mão ou por outra ferramenta,
 * não pra descrições curtas de uma funcionalidade (isso é o Agente QA).
 */

export interface ParsedTestCase {
  title: string;
  preconditions: string;
  steps: { action: string; expected: string }[];
}

function extractSection(text: string, sectionTitle: string): string | null {
  const re = new RegExp(
    `\\*\\*${sectionTitle}[^*]*\\*\\*\\s*\\n([\\s\\S]*?)(?=\\n\\*\\*[^*]+\\*\\*|\\n---|\\n##|$)`,
    "i"
  );
  const m = text.match(re);
  return m ? m[1] : null;
}

function bulletLines(section: string): string[] {
  return section
    .split("\n")
    .map((l) => l.replace(/^\s*[-*]\s*/, "").trim())
    .filter(Boolean);
}

export function parseTestPlanDocument(doc: string): ParsedTestCase[] {
  // Cada caso começa com "## " (título de nível 2) — separa por isso.
  const rawBlocks = doc.split(/\n(?=##\s+)/);
  const cases: ParsedTestCase[] = [];

  for (const block of rawBlocks) {
    const trimmed = block.trim();
    if (!trimmed.startsWith("##")) continue; // ignora texto antes do primeiro caso (cabeçalho do doc)

    const lines = trimmed.split("\n");
    const title = lines[0].replace(/^#+\s*/, "").trim();
    const body = lines.slice(1).join("\n");

    const preSection = extractSection(body, "Pré-condiç(?:ão|ões)");
    const stepsSection = extractSection(body, "Passos");
    const resultSection = extractSection(body, "Resultado esperado");

    // Bloco sem nenhuma seção estruturada não é um caso de teste — é
    // metadado do topo do documento (ex: "## Sistema: X", "## Módulo: Y").
    if (!preSection && !stepsSection && !resultSection) continue;

    const preconditions = preSection ? bulletLines(preSection).join("; ") : "";

    const steps: { action: string; expected: string }[] = [];
    if (stepsSection) {
      for (const line of stepsSection.split("\n")) {
        const numbered = line.match(/^\s*\d+\.\s*(.+)/);
        if (numbered) {
          steps.push({ action: numbered[1].replace(/\*\*/g, "").trim(), expected: "" });
          continue;
        }
        const subBullet = line.match(/^\s*[-*]\s*(?:Passo\s*\d+:\s*)?(.+)/i);
        if (subBullet && subBullet[1].trim()) {
          steps.push({ action: subBullet[1].replace(/[`*]/g, "").trim(), expected: "" });
        }
      }
    }

    const expected = resultSection ? bulletLines(resultSection).join("; ") : "";

    if (expected) {
      // O documento tem 1 resultado esperado pro cenário inteiro, não por
      // passo — anexa como um "passo" final pra não perder a informação.
      steps.push({ action: "Resultado esperado do cenário completo", expected });
    }

    if (steps.length === 0) {
      steps.push({
        action: "[Revisar] Passos não reconhecidos automaticamente neste bloco do documento",
        expected: "",
      });
    }

    cases.push({ title, preconditions, steps });
  }

  return cases;
}

/**
 * Monta UM caso de teste "E2E" combinando os passos de todos os casos
 * importados, na ordem em que aparecem no documento — pra você conseguir
 * testar o módulo inteiro em sequência, sem reiniciar do login a cada
 * cenário. Como junta cenários que podem ser contraditórios entre si
 * (ex: "preencher tudo" e "deixar em branco" no mesmo módulo), o
 * resultado é um PONTO DE PARTIDA — revise e remova o que não fizer
 * sentido antes de gerar a automação.
 */
export function buildE2ECase(cases: ParsedTestCase[], moduleLabel?: string): ParsedTestCase {
  const steps: { action: string; expected: string }[] = [];

  for (const c of cases) {
    steps.push({ action: `— Início do cenário: ${c.title} —`, expected: "" });
    for (const s of c.steps) {
      if (s.action === "Resultado esperado do cenário completo") continue; // isso é resumo, não uma ação
      steps.push(s);
    }
  }

  return {
    title: `[E2E] ${moduleLabel || "Fluxo"} — sequência completa (${cases.length} cenário(s) encadeado(s))`,
    preconditions:
      "Gerado automaticamente combinando os casos importados. Revise antes de rodar — pode ter passos " +
      "contraditórios entre si (ex: um cenário preenche tudo, outro deixa em branco de propósito). " +
      "Remova/ajuste o que não fizer sentido pra um fluxo contínuo real.",
    steps,
  };
}