import { detectEnvLabel, type EnvLabel } from "./env-label";

export interface HistRun { createdAt: Date | string; startUrl?: string | null; options?: any; report?: { tests?: any[] } }
export interface FixedElsewhere { env: EnvLabel; fixedAt: Date }

const keyOf = (t: any) => String(t.key || t.testCaseId);

/**
 * Para cada teste que FALHOU agora, procura em OUTRO ambiente um histórico "falhou e depois passou"
 * (o erro foi corrigido lá). Se ainda falha aqui, a correção provavelmente não chegou neste ambiente.
 * `history` = rodadas anteriores (qualquer ordem). Puro, para teste.
 */
export function fixedElsewhere(history: HistRun[], runEnv: EnvLabel | null, nowTests: any[]): Map<string, FixedElsewhere> {
  const out = new Map<string, FixedElsewhere>();
  if (!runEnv) return out;
  const failing = new Set(nowTests.filter((t) => t.status === "FAILED" && t.category !== "ambiente").map(keyOf));
  if (!failing.size) return out;
  const byEnv = new Map<string, { env: EnvLabel; runs: HistRun[] }>();
  for (const r of history) {
    const env = detectEnvLabel(r.startUrl, r.options?.envLabel);
    if (!env || env.key === runEnv.key) continue;
    if (!byEnv.has(env.key)) byEnv.set(env.key, { env, runs: [] });
    byEnv.get(env.key)!.runs.push(r);
  }
  for (const { env, runs } of byEnv.values()) {
    runs.sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)); // do mais antigo ao mais novo
    for (const k of failing) {
      if (out.has(k)) continue;
      let failedBefore = false, fixedAt: Date | null = null;
      for (const r of runs) {
        const t = (r.report?.tests || []).find((x: any) => keyOf(x) === k);
        if (!t) continue;
        if (t.status === "FAILED") { failedBefore = true; fixedAt = null; }
        else if (t.status === "PASSED" && failedBefore && !fixedAt) fixedAt = new Date(r.createdAt);
      }
      if (failedBefore && fixedAt) out.set(k, { env, fixedAt });
    }
  }
  return out;
}

export function fixedElsewhereNote(f: FixedElsewhere, runEnv: EnvLabel): string {
  return `Atenção: este erro já foi CORRIGIDO em ${f.env.label} (passou em ${f.fixedAt.toLocaleDateString("pt-BR")}) e ainda falha em ${runEnv.label}. A correção provavelmente ainda não foi publicada aqui.`;
}
