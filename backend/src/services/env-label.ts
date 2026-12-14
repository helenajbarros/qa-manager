/**
 * Ambiente testado na rodada (Staging, Homologação…), usado para separar os ciclos no QA Manager:
 * o que subiu só para staging não se mistura com o que foi só para homologação.
 * Reconhece pelo endereço; se não reconhecer, não rotula (o comportamento antigo continua igual).
 */
export interface EnvLabel { key: string; label: string }

const RULES: { key: string; label: string; re: RegExp }[] = [
  { key: "homologacao", label: "Homologação", re: /(^|[.\-_/])(homolog\w*|hml|hom|uat|aceite)([.\-_/]|$)/i },
  { key: "staging", label: "Staging", re: /(^|[.\-_/])(staging|stage|stg|preprod|pre-prod)([.\-_/]|$)/i },
  { key: "desenvolvimento", label: "Desenvolvimento", re: /(^|[.\-_/])(dev|develop|desenv\w*|development)([.\-_/]|$)/i },
  { key: "qa", label: "QA", re: /(^|[.\-_/])(qa|teste|test|sandbox|preview)([.\-_/]|$)/i },
];

/** `explicit` (escolha manual na rodada) vence o endereço. */
export function detectEnvLabel(url?: string | null, explicit?: string | null): EnvLabel | null {
  const ex = String(explicit || "").trim();
  if (ex) {
    const hit = RULES.find((r) => r.key === ex.toLowerCase() || r.label.toLowerCase() === ex.toLowerCase());
    if (hit) return { key: hit.key, label: hit.label };
    return { key: ex.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "custom", label: ex.slice(0, 30) };
  }
  let host = "";
  try { host = new URL(String(url || "")).hostname; } catch { return null; }
  for (const r of RULES) if (r.re.test(host)) return { key: r.key, label: r.label };
  return null;
}

/** Duas rodadas são comparáveis se o ambiente é o mesmo (ou se não dá para saber de um dos lados). */
export function sameEnv(a: EnvLabel | null, b: EnvLabel | null): boolean {
  if (!a || !b) return true;
  return a.key === b.key;
}
