jest.mock("../src/config/db", () => ({ prisma: {} }));
import { readFileSync } from "fs";
import { join } from "path";
import { parseExcelTestCases } from "../src/services/excel-import.service";
import { buildTestDataWorkbook, parseTestDataWorkbook } from "../src/services/test-data-excel.service";
import { writeWorkbook, readWorkbook } from "../src/services/xlsx-io";

describe("planilhas .xlsx (exceljs)", () => {
  it("lê o modelo oficial de casos de teste que vai no frontend", async () => {
    const buf = readFileSync(join(__dirname, "..", "..", "frontend", "public", "modelo-casos-de-teste.xlsx"));
    const r = await parseExcelTestCases(buf);
    expect(r.cases.length).toBeGreaterThan(0);
    expect(r.cases[0].steps.length).toBeGreaterThan(0);
  });

  it("agrupa passos por título e avisa de passo sem caso", async () => {
    const buf = await writeWorkbook([
      { name: "x", rows: [["Módulo", "Título do Caso", "Pré-condições", "Passo", "Resultado esperado"], ["", "", "", "órfão", ""], ["Login", "Entrar", "", "Abrir", "Tela"], ["", "", "", "Clicar", "Logado"]] },
    ]);
    const r = await parseExcelTestCases(buf);
    expect(r.cases).toHaveLength(1);
    expect(r.cases[0].steps).toHaveLength(2);
    expect(r.warnings.some((w) => w.includes("Linha 2"))).toBe(true);
  });

  it(".xls antigo ou lixo vira aviso claro", async () => {
    const r = await parseExcelTestCases(Buffer.from("lixo"));
    expect(r.cases).toEqual([]);
    expect(r.warnings[0]).toContain(".xlsx");
  });

  it("modelo de massa de dados faz ida e volta (gera e relê)", async () => {
    const buf = await buildTestDataWorkbook("", true);
    const sheets = await readWorkbook(buf);
    expect(sheets.map((s) => s.name)).toEqual(["Credenciais", "Campos", "Conjuntos", "Instruções"]);
    const parsed = await parseTestDataWorkbook(buf);
    expect(parsed.credentials.length).toBeGreaterThan(0);
    expect(parsed.fields.length).toBeGreaterThan(0);
    expect(parsed.datasets.length).toBeGreaterThan(0);
  });

  it("não executa fórmulas nem quebra com células ricas", async () => {
    const buf = await writeWorkbook([{ name: "a", rows: [["=1+1", "texto"]] }]);
    const s = await readWorkbook(buf);
    expect(s[0].rows[0][1]).toBe("texto");
  });
});
