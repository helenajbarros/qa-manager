import fs from "fs";
import path from "path";
import { AsyncLocalStorage } from "async_hooks";

/**
 * Uso da IA por pessoa e por dia + limites diários.
 * Quem chamou é guardado por requisição (AsyncLocalStorage): vale também para a rodada que continua em segundo plano.
 * Rodadas agendadas/webhook entram como "Sistema". Dados em uploads/.private (volume local, fora do zip).
 */
const DIR = path.join(__dirname, "..", "..", "uploads", ".private");
const USAGE_FILE = path.join(DIR, "ai-usage.json");
const LIMITS_FILE = path.join(DIR, "ai-limits.json");

export const SYSTEM_USER = "sistema";
const als = new AsyncLocalStorage<{ userId: string }>();

export function withAIUser<T>(userId: string | undefined, fn: () => T): T {
  return als.run({ userId: userId || SYSTEM_USER }, fn);
}
const currentUser = () => als.getStore()?.userId || SYSTEM_USER;

type Day = Record<string, { calls: number; inTok: number; outTok: number }>;
type Usage = Record<string, Day>;

export interface Limits { dailyPerUser: number; dailyTotal: number } // 0 = sem limite
export const DEFAULT_LIMITS: Limits = { dailyPerUser: 200, dailyTotal: 1000 };

const today = () => new Date().toISOString().slice(0, 10);

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file: string, data: unknown) {
  try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file, JSON.stringify(data), { mode: 0o600 }); } catch { /* sem disco: segue sem registrar */ }
}

export function getLimits(): Limits {
  const l = readJson<Partial<Limits>>(LIMITS_FILE, {});
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : d);
  return { dailyPerUser: n(l.dailyPerUser, DEFAULT_LIMITS.dailyPerUser), dailyTotal: n(l.dailyTotal, DEFAULT_LIMITS.dailyTotal) };
}
export function setLimits(l: Partial<Limits>): Limits {
  const next = { ...getLimits(), ...l };
  next.dailyPerUser = Math.max(0, Math.floor(Number(next.dailyPerUser) || 0));
  next.dailyTotal = Math.max(0, Math.floor(Number(next.dailyTotal) || 0));
  writeJson(LIMITS_FILE, next);
  return next;
}

/** Preço por milhão de tokens (US$) e crédito que você tem — editáveis, porque o preço varia por modelo. Custo é ESTIMATIVA. */
export interface Billing { priceIn: number; priceOut: number; credit: number; since: string } // credit 0 = não informado
const BILLING_FILE = path.join(DIR, "ai-billing.json");
export const DEFAULT_BILLING: Billing = { priceIn: 3, priceOut: 15, credit: 0, since: "" };
export function getBilling(): Billing {
  const b = readJson<Partial<Billing>>(BILLING_FILE, {});
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  return { priceIn: n(b.priceIn, DEFAULT_BILLING.priceIn), priceOut: n(b.priceOut, DEFAULT_BILLING.priceOut), credit: n(b.credit, 0), since: typeof b.since === "string" ? b.since : "" };
}
export function setBilling(b: Partial<Billing>): Billing {
  const next = { ...getBilling(), ...b };
  writeJson(BILLING_FILE, next);
  return getBilling();
}
export function costOf(inTok: number, outTok: number, b: Billing): number {
  return (inTok * b.priceIn + outTok * b.priceOut) / 1_000_000;
}
/** Gasto estimado: total dos dias guardados (até 35) e, se informou crédito, o gasto desde a data dele. */
export function spendReport() {
  const usage = readJson<Usage>(USAGE_FILE, {});
  const b = getBilling();
  let total = 0, since = 0;
  const byDay: Record<string, number> = {};
  for (const [date, users] of Object.entries(usage)) {
    let c = 0;
    for (const u of Object.values(users)) c += costOf(u.inTok, u.outTok, b);
    byDay[date] = c; total += c;
    if (b.since && date >= b.since) since += c;
  }
  return { billing: b, byDay, total, sinceCredit: since, remaining: b.credit > 0 ? Math.max(0, b.credit - since) : null };
}

/** Decide se ainda dá para chamar a IA hoje (puro, para teste). */
export function quotaDecision(day: Day, user: string, limits: Limits): { ok: boolean; reason?: string } {
  const mine = day[user]?.calls || 0;
  const total = Object.values(day).reduce((a, x) => a + x.calls, 0);
  if (limits.dailyPerUser > 0 && mine >= limits.dailyPerUser) return { ok: false, reason: `Limite diário de IA por pessoa atingido (${limits.dailyPerUser} chamadas).` };
  if (limits.dailyTotal > 0 && total >= limits.dailyTotal) return { ok: false, reason: `Limite diário de IA do sistema atingido (${limits.dailyTotal} chamadas).` };
  return { ok: true };
}

export function checkAIQuota(): { ok: boolean; reason?: string } {
  const usage = readJson<Usage>(USAGE_FILE, {});
  return quotaDecision(usage[today()] || {}, currentUser(), getLimits());
}

export function recordAIUsage(inTok = 0, outTok = 0) {
  const usage = readJson<Usage>(USAGE_FILE, {});
  const d = today();
  const day = (usage[d] ||= {});
  const u = (day[currentUser()] ||= { calls: 0, inTok: 0, outTok: 0 });
  u.calls += 1; u.inTok += Math.max(0, Number(inTok) || 0); u.outTok += Math.max(0, Number(outTok) || 0);
  // guarda só os últimos 35 dias
  for (const k of Object.keys(usage).sort().slice(0, -35)) delete usage[k];
  writeJson(USAGE_FILE, usage);
}

export function usageReport(): { limits: Limits; today: string; days: { date: string; users: { userId: string; calls: number; inTok: number; outTok: number }[] }[] } {
  const usage = readJson<Usage>(USAGE_FILE, {});
  const dates = Object.keys(usage).sort().reverse().slice(0, 7);
  return { limits: getLimits(), today: today(), days: dates.map((date) => ({ date, users: Object.entries(usage[date]).map(([userId, v]) => ({ userId, ...v })).sort((a, b) => b.calls - a.calls) })) };
}

export class AIQuotaError extends Error {
  constructor(msg: string) { super(msg); this.name = "AIQuotaError"; }
}

/** Chamada à API da Anthropic com limite diário e contagem por pessoa. Lança AIQuotaError se passou do limite. */
export async function anthropicFetch(body: Record<string, unknown>): Promise<Response> {
  const q = checkAIQuota();
  if (!q.ok) throw new AIQuotaError(q.reason || "Limite diário de IA atingido.");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY as string, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(body),
  });
  try {
    const u: any = (await response.clone().json())?.usage;
    recordAIUsage(u?.input_tokens, u?.output_tokens);
  } catch {
    recordAIUsage();
  }
  return response;
}
