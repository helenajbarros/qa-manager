import { prisma } from "../config/db";
import { loadMemory, addRule, addPublic, addIgnore, fingerprint } from "./robot-memory.service";
import { parseRule } from "./rules-engine";

/**
 * O robô aprende OBSERVANDO e propõe: "notei que o desconto nunca passou de 10% — guardo como regra?".
 * Nada vira regra sem você aceitar. Recusar faz o robô não propor a mesma coisa de novo.
 */
export interface Measure {
  label: string; // normalizado
  display: string;
  unit: "%" | "R$";
  value: number;
}
export interface Observation {
  label: string;
  display: string;
  unit: "%" | "R$";
  min: number;
  max: number;
  count: number;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const toNum = (s: string) => (s.includes(",") ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s));
// só rótulos que costumam ter limite de negócio em R$ (preço e total variam à toa)
const MONEY_LIMIT_LABELS = /\b(taxa|frete|juros|multa|desconto|cashback|comissao|tarifa|limite)\b/;

/** Pares "Rótulo: 10%" / "Rótulo R$ 5,00" linha a linha. */
export function extractMeasures(text: string): Measure[] {
  const out: Measure[] = [];
  const NUM = "(\\d{1,3}(?:\\.\\d{3})*(?:,\\d+)?|\\d+(?:[.,]\\d+)?)";
  for (const line of String(text || "").split(/\n+/).slice(0, 400)) {
    const l = line.trim();
    if (l.length > 80) continue;
    let m = l.match(new RegExp(`^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ ]{2,30}?)\\s*(?:[:\\-–]|aplicad[oa]:?)?\\s*${NUM}\\s*%`, "i"));
    if (m) {
      const label = norm(m[1]);
      if (label.length >= 3) out.push({ label, display: m[1].trim().toLowerCase(), unit: "%", value: toNum(m[2]) });
      continue;
    }
    m = l.match(new RegExp(`^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ ]{2,30}?)\\s*[:\\-–]?\\s*R\\$\\s*${NUM}`, "i"));
    if (m && MONEY_LIMIT_LABELS.test(norm(m[1]))) out.push({ label: norm(m[1]), display: m[1].trim().toLowerCase(), unit: "R$", value: toNum(m[2]) });
  }
  return out;
}

export function mergeObservations(prev: Observation[], measures: Measure[]): Observation[] {
  const map = new Map(prev.map((o) => [`${o.label}|${o.unit}`, { ...o }]));
  for (const m of measures) {
    if (Number.isNaN(m.value)) continue;
    const k = `${m.label}|${m.unit}`;
    const o = map.get(k);
    if (o) { o.min = Math.min(o.min, m.value); o.max = Math.max(o.max, m.value); o.count++; }
    else map.set(k, { label: m.label, display: m.display, unit: m.unit, min: m.value, max: m.value, count: 1 });
  }
  return [...map.values()];
}

export interface Proposal {
  kind: "rule" | "public" | "case";
  text: string;
  why: string;
  fp: string;
  /** só para kind="case": passos em português */
  steps?: { action: string; expected: string }[];
}

const fmt = (n: number, unit: string) => (unit === "%" ? `${String(n).replace(".", ",")}%` : `R$ ${n.toFixed(2).replace(".", ",")}`);

/** Observações estáveis (≥3 leituras, variando pouco) viram proposta de regra, se ainda não existe regra para o rótulo. */
export function proposalsFromObservations(obs: Observation[], existingRules: string[]): Proposal[] {
  const subjects = existingRules.map((r) => parseRule(r)?.subject).filter(Boolean).map((s) => norm(s as string));
  const out: Proposal[] = [];
  for (const o of obs) {
    if (o.count < 3) continue;
    if (subjects.some((s) => s && (o.label.includes(s) || s.includes(o.label)))) continue;
    const text = `${o.display} máximo é ${fmt(o.max, o.unit)}`;
    if (!parseRule(text)) continue;
    out.push({ kind: "rule", text, why: `Em ${o.count} leituras, "${o.display}" ficou entre ${fmt(o.min, o.unit)} e ${fmt(o.max, o.unit)}.`, fp: fingerprint("prop", "", `${o.label}|${o.unit}`) });
  }
  return out;
}

export function proposalsFromAccess(findings: { message: string }[]): Proposal[] {
  const out: Proposal[] = [];
  for (const f of findings) {
    const m = f.message.match(/^(\/\S*) abre SEM login\. Confira se esta tela deveria ser p/);
    if (m) out.push({ kind: "public", text: m[1], why: `${m[1]} abre sem login. É pública de propósito?`, fp: fingerprint("prop", "", `public|${m[1]}`) });
  }
  return out;
}

// ---------- persistência (TestData kind="memory") ----------
export async function loadObservations(projectId: string): Promise<Observation[]> {
  const rows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "memory" } }).catch(() => []);
  return rows.filter((r) => r.data?.type === "obs").map((r) => r.data.obs as Observation);
}

export async function saveObservations(projectId: string, obs: Observation[]) {
  for (const o of obs) {
    const name = `obs:${o.label}|${o.unit}`;
    await prisma.testData.upsert({
      where: { projectId_kind_name: { projectId, kind: "memory", name } },
      update: { data: { type: "obs", obs: o } },
      create: { projectId, kind: "memory", name, data: { type: "obs", obs: o }, source: "robo" },
    });
  }
}

export async function listProposals(projectId: string): Promise<(Proposal & { id: string })[]> {
  const rows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "memory" } }).catch(() => []);
  return rows.filter((r) => r.data?.type === "proposal").map((r) => ({ id: r.id, ...r.data.proposal }));
}

/** Guarda propostas novas (sem repetir as já pendentes, as recusadas e as que já viraram regra/tela pública). */
export async function saveProposals(projectId: string, proposals: Proposal[]): Promise<number> {
  const mem = await loadMemory(projectId);
  const pending = new Set((await listProposals(projectId)).map((p) => p.fp));
  let n = 0;
  for (const p of proposals) {
    if (pending.has(p.fp) || mem.ignored.has(p.fp)) continue;
    if (p.kind === "public" && mem.publicPaths.has(p.text)) continue;
    if (p.kind === "rule" && mem.rules.some((r) => r.text.toLowerCase() === p.text.toLowerCase())) continue;
    await prisma.testData.upsert({
      // nome próprio ("proposal:"): o "falso alarme" usa o fp puro como nome, e os dois não podem colidir
      where: { projectId_kind_name: { projectId, kind: "memory", name: `proposal:${p.fp}` } },
      update: {},
      create: { projectId, kind: "memory", name: `proposal:${p.fp}`, data: { type: "proposal", proposal: p }, source: "robo", confirmed: false },
    });
    n++;
  }
  return n;
}

export async function resolveProposal(projectId: string, id: string, accept: boolean): Promise<boolean> {
  const rows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "memory" } }).catch(() => []);
  const row = rows.find((r) => r.id === id && r.data?.type === "proposal");
  if (!row) return false;
  const p: Proposal = row.data.proposal;
  if (accept) {
    if (p.kind === "public") await addPublic(projectId, p.text);
    else if (p.kind === "case" && p.steps?.length) await prisma.testCase.create({ data: { projectId, title: p.text, module: "Documentos", type: "FUNCTIONAL", priority: "MEDIUM", status: "READY", steps: p.steps, isAutomated: false, tags: ["doc-sugerido"] } });
    else await addRule(projectId, p.text);
  } else {
    await addIgnore(projectId, p.fp, `Sugestão recusada: ${p.text}`);
  }
  await prisma.testData.deleteMany({ where: { id, kind: "memory" } });
  return true;
}
