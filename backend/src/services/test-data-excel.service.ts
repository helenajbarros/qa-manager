import { readWorkbook, writeWorkbook, SheetData } from "./xlsx-io";
import { prisma } from "../config/db";
import { saveCredential, saveFieldRule, slug, FieldType } from "./test-data.service";

/**
 * Importar/exportar a massa de dados por Excel.
 * Abas: Credenciais | Campos | Conjuntos (+ Instruções, ignorada na importação).
 * Senhas nunca saem em texto na exportação (aparecem como ••••••••); ao importar,
 * senha em branco ou ••••••••  significa "manter a atual".
 */
export const MASK = "••••••••";

const SHEET_CRED = "Credenciais";
const SHEET_FIELDS = "Campos";
const SHEET_SETS = "Conjuntos";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function pick(row: Record<string, any>, ...names: string[]): string {
  const keys = Object.keys(row);
  for (const n of names) {
    const k = keys.find((x) => norm(x).startsWith(norm(n)));
    if (k !== undefined) return String(row[k] ?? "").trim();
  }
  return "";
}

const splitList = (s: string) => s.split(/[;\n]/).map((x) => x.trim()).filter(Boolean);

export interface ParsedTestData {
  credentials: { profile: string; username: string; password: string; environment: string }[];
  fields: { key: string; type?: string; valid: string[]; invalid: string[] }[];
  datasets: { name: string; columns: string[]; rows: string[][] }[];
  warnings: string[];
}

export async function parseTestDataWorkbook(buf: Buffer): Promise<ParsedTestData> {
  const out: ParsedTestData = { credentials: [], fields: [], datasets: [], warnings: [] };
  let wb: SheetData[];
  try {
    wb = await readWorkbook(buf);
  } catch (err: any) {
    out.warnings.push(`Não consegui abrir o arquivo — confira se é um .xlsx válido (${err.message}).`);
    return out;
  }
  const sheetByName = (name: string) => wb.find((s) => norm(s.name) === norm(name));
  // Aba -> objetos por cabeçalho (como o antigo sheet_to_json)
  const asObjects = (s: SheetData): Record<string, any>[] => {
    const header = s.rows[0] || [];
    return s.rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]).filter(([h]) => h)));
  };

  const cred = sheetByName(SHEET_CRED);
  if (cred) {
    for (const [i, row] of asObjects(cred).entries()) {
      const profile = pick(row, "perfil");
      const username = pick(row, "usuario", "login", "e-mail", "email");
      if (!profile && !username) continue;
      if (!profile || !username) {
        out.warnings.push(`Credenciais, linha ${i + 2}: preencha Perfil e Usuário.`);
        continue;
      }
      out.credentials.push({ profile, username, password: pick(row, "senha"), environment: pick(row, "ambiente") });
    }
  } else out.warnings.push(`Aba "${SHEET_CRED}" não encontrada (ignorada).`);

  const fields = sheetByName(SHEET_FIELDS);
  if (fields) {
    for (const [i, row] of asObjects(fields).entries()) {
      const key = pick(row, "campo");
      if (!key) continue;
      if (!slug(key)) {
        out.warnings.push(`Campos, linha ${i + 2}: nome de campo inválido.`);
        continue;
      }
      out.fields.push({
        key,
        type: pick(row, "tipo") || undefined,
        valid: splitList(pick(row, "valores validos", "validos", "valido")),
        invalid: splitList(pick(row, "valores invalidos", "invalidos", "invalido")),
      });
    }
  } else out.warnings.push(`Aba "${SHEET_FIELDS}" não encontrada (ignorada).`);

  const sets = sheetByName(SHEET_SETS);
  if (sets) {
    const rows = sets.rows as any[][];
    const header = (rows[0] || []).map((h) => String(h).trim());
    const nameCol = header.findIndex((h) => norm(h).startsWith("conjunto"));
    if (nameCol >= 0) {
      const columns = header.filter((_, i) => i !== nameCol && header[i]);
      const map = new Map<string, string[][]>();
      for (const r of rows.slice(1)) {
        const name = String(r[nameCol] ?? "").trim();
        if (!name) continue;
        const values = header.map((h, i) => (i === nameCol || !h ? null : String(r[i] ?? ""))).filter((v) => v !== null) as string[];
        map.set(name, [...(map.get(name) || []), values]);
      }
      for (const [name, r] of map) out.datasets.push({ name, columns, rows: r });
    }
  }
  return out;
}

export async function importTestData(projectId: string, buf: Buffer) {
  const parsed = await parseTestDataWorkbook(buf);
  let credentials = 0;
  let fields = 0;
  let datasets = 0;
  for (const c of parsed.credentials) {
    const password = c.password === MASK ? "" : c.password;
    await saveCredential(projectId, { profile: c.profile, username: c.username, password, environment: c.environment }, "excel");
    credentials++;
  }
  for (const f of parsed.fields) {
    await saveFieldRule(projectId, { key: f.key, type: f.type as FieldType | undefined, valid: f.valid, invalid: f.invalid }, "excel");
    fields++;
  }
  for (const d of parsed.datasets) {
    const name = slug(d.name);
    if (!name) continue;
    await prisma.testData.upsert({
      where: { projectId_kind_name: { projectId, kind: "dataset", name } },
      create: { projectId, kind: "dataset", name, data: { columns: d.columns, rows: d.rows }, source: "excel" },
      update: { data: { columns: d.columns, rows: d.rows }, source: "excel" },
    });
    datasets++;
  }
  return { credentials, fields, datasets, warnings: parsed.warnings };
}

/** Planilha com os dados atuais do projeto (ou exemplos, se estiver vazio). */
export async function buildTestDataWorkbook(projectId: string, template = false): Promise<Buffer> {
  const rows = template ? [] : await prisma.testData.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } });
  const creds = rows.filter((r: any) => r.kind === "credential");
  const fields = rows.filter((r: any) => r.kind === "field" && r.confirmed);
  const sets = rows.filter((r: any) => r.kind === "dataset");

  const credRows: string[][] = [["Perfil", "Usuário", "Senha", "Ambiente"]];
  if (creds.length) creds.forEach((c: any) => credRows.push([c.name, c.data?.username || "", c.data?.passwordEnc ? MASK : "", c.data?.environment || ""]));
  else {
    credRows.push(["admin", "admin@empresa.com", "SenhaDeTeste@1", "homologação"]);
    credRows.push(["usuario_comum", "usuario@empresa.com", "SenhaDeTeste@2", "homologação"]);
  }

  const fieldRows: string[][] = [["Campo", "Tipo", "Valores válidos (separe por ;)", "Valores inválidos (separe por ;)"]];
  if (fields.length)
    fields.forEach((f: any) => fieldRows.push([f.name, f.data?.type || "text", (f.data?.valid || []).join("; "), (f.data?.invalid || []).join("; ")]));
  else {
    fieldRows.push(["cpf", "cpf", "", "111.111.111-11; 123"]);
    fieldRows.push(["email", "email", "", "abc; abc@"]);
    fieldRows.push(["nome", "name", "Maria", ""]);
  }

  const setRows: string[][] = [["Conjunto", "campo1", "campo2"]];
  if (sets.length) {
    const cols: string[] = sets[0].data?.columns || [];
    setRows[0] = ["Conjunto", ...cols];
    sets.forEach((s: any) => (s.data?.rows || []).forEach((r: string[]) => setRows.push([s.name, ...r])));
  } else {
    setRows.push(["cadastro_valido", "Maria", "maria@exemplo.com"]);
    setRows.push(["cadastro_limite", "x", "a@b.co"]);
  }

  const help: string[][] = [
    ["Como preencher"],
    ["Credenciais: um perfil por linha. Senha em branco ou ••••••••  = manter a atual. Use nos testes como {{admin.usuario}} e {{admin.senha}}."],
    ["Campos: nome do campo como aparece na tela (name/id/label). Tipos: cpf, cnpj, rg, cnh, titulo, pis, cartao, placa, renavam, email, phone, cep, date, number, url, name, fullname, username, address, city, state, text."],
    ["Valores válidos em branco = o sistema gera sozinho (CPF/CNPJ válidos, e-mail único etc.). Inválidos em branco = gera os padrões do tipo."],
    ["Conjuntos: use {{dados.<conjunto>.<coluna>}} nos scripts (usa a primeira linha do conjunto)."],
  ];

  return writeWorkbook([
    { name: SHEET_CRED, rows: credRows, widths: [20, 32, 24, 18] },
    { name: SHEET_FIELDS, rows: fieldRows, widths: [20, 14, 40, 40] },
    { name: SHEET_SETS, rows: setRows, widths: [22, 20, 20, 20] },
    { name: "Instruções", rows: help, widths: [140] },
  ]);
}
