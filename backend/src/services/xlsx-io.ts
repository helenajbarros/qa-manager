import ExcelJS from "exceljs";

/**
 * Leitura/escrita de planilhas .xlsx (no lugar da biblioteca `xlsx`, que tem falhas
 * de segurança sem correção). Só .xlsx — o formato antigo .xls não é suportado.
 */
export interface SheetData {
  name: string;
  rows: string[][];
  widths?: number[];
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as any;
    if (Array.isArray(o.richText)) return o.richText.map((t: any) => t.text).join("");
    if (o.result !== undefined && o.result !== null) return cellText(o.result);
    if (typeof o.text === "string") return o.text; // hyperlink
    if (o.error) return "";
    return "";
  }
  return String(v);
}

/** Lê todas as abas como matrizes de texto (linhas vazias no fim são descartadas). */
export async function readWorkbook(buf: Buffer): Promise<SheetData[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  return wb.worksheets.map((ws) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const cells: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) cells.push(cellText(row.getCell(c).value).trim() === "" ? "" : cellText(row.getCell(c).value));
      rows[n - 1] = cells;
    });
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    while (rows.length && rows[rows.length - 1].every((c) => c === "")) rows.pop();
    return { name: ws.name, rows };
  });
}

export async function writeWorkbook(sheets: SheetData[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    s.rows.forEach((r) => ws.addRow(r));
    s.widths?.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    if (s.rows.length > 1) ws.getRow(1).font = { bold: true };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
