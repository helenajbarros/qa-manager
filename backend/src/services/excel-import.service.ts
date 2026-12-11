import { readWorkbook } from "./xlsx-io";

/**
 * Importa casos de teste a partir de uma planilha Excel (.xlsx) —
 * pensado pra quem já mantém os casos de teste numa planilha (fora
 * desta ferramenta) e quer trazer tudo de uma vez, sem digitar de novo.
 *
 * Formato esperado (ver frontend/public/modelo-casos-de-teste.xlsx):
 *   Módulo | Título do Caso | Pré-condição | Passo | Resultado Esperado
 * Cada LINHA é um passo. "Título do Caso" só precisa ser preenchido na
 * primeira linha de cada caso — linhas seguintes com esse campo vazio
 * são tratadas como mais um passo do MESMO caso (igual mesclar células
 * no Excel, mas sem precisar mesclar de verdade).
 *
 * Depois de importado, cada caso entra sem automationScript — usa-se o
 * botão "Gerar automação" (já existente pra qualquer caso de teste) pra
 * transformar os passos em script de automação de verdade.
 */

export interface ParsedExcelTestCase {
  module?: string;
  title: string;
  preconditions: string;
  steps: { action: string; expected: string }[];
}

export interface ExcelImportResult {
  cases: ParsedExcelTestCase[];
  warnings: string[];
}

const HEADER_ALIASES: Record<string, string[]> = {
  module: ["módulo", "modulo"],
  title: ["título do caso", "titulo do caso", "caso de teste", "título", "titulo"],
  preconditions: ["pré-condição", "pre-condicao", "precondicao", "pré-condições", "condição prévia"],
  step: ["passo", "ação", "acao", "passos"],
  expected: ["resultado esperado", "resultado", "esperado"],
};

function normalizeHeader(h: string): string {
  return String(h || "").trim().toLowerCase();
}

function findColumn(headerRow: string[], key: keyof typeof HEADER_ALIASES): number {
  const aliases = HEADER_ALIASES[key];
  return headerRow.findIndex((h) => aliases.includes(normalizeHeader(h)));
}

export async function parseExcelTestCases(fileBuffer: Buffer): Promise<ExcelImportResult> {
  const warnings: string[] = [];
  let sheets: Awaited<ReturnType<typeof readWorkbook>>;
  try {
    sheets = await readWorkbook(fileBuffer);
  } catch (err: any) {
    return { cases: [], warnings: [`Não consegui abrir o arquivo — confira se é mesmo um .xlsx válido (o formato antigo .xls não é aceito; salve como .xlsx) (${err.message}).`] };
  }

  // Usa a primeira aba da planilha — o modelo oficial chama ela de
  // "Casos de Teste", mas aceita qualquer nome, pra não travar quem
  // usa uma planilha própria com nome diferente.
  if (!sheets[0]) {
    return { cases: [], warnings: ["A planilha não tem nenhuma aba."] };
  }
  const rows: any[][] = sheets[0].rows;

  if (rows.length < 2) {
    return { cases: [], warnings: ["A planilha está vazia (só tem o cabeçalho, ou nem isso)."] };
  }

  const headerRow = (rows[0] as any[]).map((h) => String(h || ""));
  const colModule = findColumn(headerRow, "module");
  const colTitle = findColumn(headerRow, "title");
  const colPre = findColumn(headerRow, "preconditions");
  const colStep = findColumn(headerRow, "step");
  const colExpected = findColumn(headerRow, "expected");

  if (colTitle === -1 || colStep === -1) {
    return {
      cases: [],
      warnings: [
        'Não encontrei as colunas obrigatórias "Título do Caso" e "Passo" no cabeçalho. ' +
          "Baixe o modelo (link na tela) pra conferir os nomes exatos esperados.",
      ],
    };
  }

  const cases: ParsedExcelTestCase[] = [];
  let current: ParsedExcelTestCase | null = null;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => String(c || "").trim() === "")) continue; // linha em branco — separador visual, ignora

    const title = String(row[colTitle] ?? "").trim();
    const step = String(row[colStep] ?? "").trim();
    const expected = colExpected !== -1 ? String(row[colExpected] ?? "").trim() : "";
    const moduleVal = colModule !== -1 ? String(row[colModule] ?? "").trim() : "";
    const pre = colPre !== -1 ? String(row[colPre] ?? "").trim() : "";

    if (title) {
      // Título preenchido = começa um caso novo.
      if (current) cases.push(current);
      current = { module: moduleVal || undefined, title, preconditions: pre, steps: [] };
    }

    if (!current) {
      // Passo aparece antes de qualquer título — não sabemos a qual caso pertence.
      warnings.push(`Linha ${i + 1}: passo encontrado antes de qualquer "Título do Caso" — ignorada.`);
      continue;
    }

    if (step) {
      current.steps.push({ action: step, expected });
    }
  }
  if (current) cases.push(current);

  const validCases = cases.filter((c) => c.steps.length > 0);
  const emptyCases = cases.length - validCases.length;
  if (emptyCases > 0) {
    warnings.push(`${emptyCases} caso(s) sem nenhum passo preenchido foram ignorados.`);
  }

  return { cases: validCases, warnings };
}
