import { prisma } from "../config/db";

/**
 * Memória do robô por projeto (guardada em TestData, kind="memory"):
 *  - ignore: achados marcados como "falso alarme" — não aparecem mais nas próximas rodadas;
 *  - rule: regras de negócio em texto livre ("desconto máximo é 10%") — a IA usa ao revisar telas e sugerir casos.
 */
export const fingerprint = (type: string, path: string, text: string): string => {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return `${type}:${path}:${(h >>> 0).toString(36)}`;
};

export interface Memory {
  ignored: Map<string, { id: string; label: string }>;
  rules: { id: string; text: string }[];
  /** telas que podem abrir sem login (não avisar) */
  publicPaths: Set<string>;
  publicList: { id: string; path: string }[];
}

export async function loadMemory(projectId: string): Promise<Memory> {
  let rows: any[] = [];
  try {
    rows = await prisma.testData.findMany({ where: { projectId, kind: "memory" }, orderBy: { createdAt: "asc" } });
  } catch {
    rows = []; // sem memória disponível: o robô segue sem ela
  }
  const ignored = new Map<string, { id: string; label: string }>();
  const rules: { id: string; text: string }[] = [];
  const publicPaths = new Set<string>();
  const publicList: { id: string; path: string }[] = [];
  for (const r of rows) {
    if (r.data?.type === "ignore") ignored.set(r.name, { id: r.id, label: r.data.label || r.name });
    if (r.data?.type === "rule" && r.data.text) rules.push({ id: r.id, text: String(r.data.text) });
    if (r.data?.type === "public" && r.data.path) { publicPaths.add(String(r.data.path)); publicList.push({ id: r.id, path: String(r.data.path) }); }
  }
  return { ignored, rules, publicPaths, publicList };
}

export async function addIgnore(projectId: string, fp: string, label: string) {
  return prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "memory", name: fp } },
    update: { data: { type: "ignore", label: label.slice(0, 300) } },
    create: { projectId, kind: "memory", name: fp, data: { type: "ignore", label: label.slice(0, 300) }, source: "manual" },
  });
}

/** Tira o "Regra:"/"Lembre que" do começo e espaços repetidos: a regra fica só com o conteúdo. */
export function cleanRuleText(text: string): string {
  return text
    .trim()
    .replace(/^(?:regra|lembre(?:-se)?|lembra|anote|anota|saiba)\s*(?:que|:|-)?\s*/i, "")
    .replace(/\s+/g, " ")
    .slice(0, 400)
    .trim();
}

/** Pergunta ou comando, não uma regra (ex.: "o que você aprendeu?"). */
export function looksLikeQuestion(text: string): boolean {
  return /\?\s*$/.test(text.trim()) || /^(o que|qual|quais|como|quando|onde|por que|ajuda|help)\b/i.test(text.trim());
}

export async function addRule(projectId: string, text: string) {
  const clean = cleanRuleText(text);
  return prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "memory", name: fingerprint("rule", "", clean) } },
    update: { data: { type: "rule", text: clean } },
    create: { projectId, kind: "memory", name: fingerprint("rule", "", clean), data: { type: "rule", text: clean }, source: "manual" },
  });
}

/** Marca cada achado com seu `fp` e remove os que você já classificou como falso alarme. */
export function applyMemory<T>(items: T[], fpOf: (item: T) => string, mem: Memory): { kept: (T & { fp: string })[]; suppressed: number } {
  const kept: (T & { fp: string })[] = [];
  let suppressed = 0;
  for (const it of items) {
    const fp = fpOf(it);
    if (mem.ignored.has(fp)) suppressed++;
    else kept.push({ ...(it as any), fp });
  }
  return { kept, suppressed };
}

export async function addPublic(projectId: string, path: string) {
  const clean = path.trim().slice(0, 200);
  return prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "memory", name: `public:${clean}` } },
    update: { data: { type: "public", path: clean } },
    create: { projectId, kind: "memory", name: `public:${clean}`, data: { type: "public", path: clean }, source: "chat" },
  });
}

/** Edita o texto de uma regra já guardada (mantém o mesmo registro). */
export async function updateRule(projectId: string, id: string, text: string): Promise<boolean> {
  const clean = cleanRuleText(text);
  if (clean.length < 5) return false;
  const rows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "memory" } });
  const row = rows.find((r) => r.id === id && r.data?.type === "rule");
  if (!row) return false;
  await prisma.testData.update({ where: { id }, data: { data: { type: "rule", text: clean } } });
  return true;
}
