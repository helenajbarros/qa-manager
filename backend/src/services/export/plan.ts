import { slug } from "../test-data.service";
import { ALL_GEN_NAMES, GEN_TOKENS, GEN_FUNCTIONS, GenName as DocName } from "../br-docs";
import { generateCPF, generateCNPJ } from "../exploratory.service";
import { parseScript, Recipe } from "./ir";
import { ExportOptions, envNames } from "./options";
import type { ProjectFit } from "../project-detect.service";

export interface ExportCase {
  title: string;
  module?: string | null;
  script: string;
  tags: string[];
  lastStatus?: string | null;
  lastError?: string | null;
}

export interface ExportInput {
  projectName: string;
  baseUrl: string;
  loginUrl?: string | null;
  profiles: { profile: string; username: string }[];
  cases: ExportCase[];
  report?: { createdAt: string; totalTests: number; passed: number; failed: number; regressions?: number } | null;
  /** o que mudou desde a exportação anterior (mais recente primeiro); vai no README e no NOVIDADES.md */
  changes?: import("./changes").ChangeEntry[];
}

export interface PlannedCase {
  title: string;
  tags: string[];
  recipe: Recipe;
  /** última rodada na plataforma falhou: texto do aviso (sem idioma) */
  failedNote?: string;
}

export interface PlannedGroup {
  /** nome de pasta/arquivo: "cadastro", "sem_sessao" */
  slug: string;
  name: string;
  noSession: boolean;
  cases: PlannedCase[];
}

export interface Plan {
  input: ExportInput;
  opts: ExportOptions;
  name: string; // slug do projeto
  baseUrl: string;
  loginUrl: string;
  groups: PlannedGroup[];
  profiles: { profile: string; username: string }[];
  mainProfile: string;
  env: ReturnType<typeof envNames>;
  warnings: string[];
  totalCases: number;
  /** recursos usados pelos testes (para dependências/arquivos de apoio) */
  uses: { a11y: boolean; perf: boolean; responsive: boolean };
  /** convenções do projeto do cliente (quando foi enviado um para encaixar) */
  fit?: ProjectFit | null;
}

/** Valor de um campo, já separado em literal / credencial / gerador. */
export type Val =
  | { t: "lit"; s: string }
  | { t: "cred"; profile: string; field: "usuario" | "senha" }
  | { t: "gen"; name: GenName };

export type GenName = "cpf" | "cnpj" | "email" | "user" | "timestamp" | DocName;

const GEN: Record<string, GenName> = {
  ...(Object.fromEntries(ALL_GEN_NAMES.map((n) => [GEN_TOKENS[n], n])) as Record<string, DocName>),
  cpf_valido: "cpf",
  cnpj_valido: "cnpj",
  email_unico: "email",
  usuario_unico: "user",
  timestamp: "timestamp",
};

const rnd = () => Math.random().toString(36).slice(2, 10);

export function parseValue(raw: string, opts: ExportOptions, warn: (m: string) => void): Val {
  const m = raw.match(/^\{\{\s*([A-Za-z0-9_.\-]+)\s*\}\}$/);
  if (!m) {
    if (/\{\{.*\}\}/.test(raw)) warn(`Variável embutida em texto sem equivalente: ${raw}`);
    return { t: "lit", s: raw };
  }
  const name = m[1].toLowerCase();
  const g = GEN[name];
  if (g) {
    if (opts.testData === "fixed") {
      const fixed = (ALL_GEN_NAMES as readonly string[]).includes(g)
        ? GEN_FUNCTIONS[g as DocName]()
        : { cpf: generateCPF(), cnpj: generateCNPJ(), email: `qa.${rnd()}@exemplo.com`, user: `qa_${rnd()}`, timestamp: String(Date.now()) }[g as "cpf" | "cnpj" | "email" | "user" | "timestamp"];
      return { t: "lit", s: fixed };
    }
    return { t: "gen", name: g };
  }
  const c = name.match(/^([a-z0-9_]+)\.(usuario|senha)$/);
  if (c) return { t: "cred", profile: c[1], field: c[2] as "usuario" | "senha" };
  warn(`Variável sem equivalente no projeto exportado: ${raw}`);
  return { t: "lit", s: raw };
}

/** Só guarda a resposta do goto se alguém a verificar depois (evita variável sem uso). */
function normalizeRecipe(r: Recipe): Recipe {
  const checks = r.steps.some((s) => s.k === "expectStatusOk");
  if (!checks) r.steps = r.steps.map((s) => (s.k === "goto" && s.captureStatus ? { ...s, captureStatus: false } : s));
  // `const __abaN = page;` só serve se alguém voltar para essa aba depois
  const all = r.steps.filter((s): s is { k: "raw"; code: string } => s.k === "raw").map((s) => s.code);
  r.steps = r.steps.filter((s) => {
    const m = s.k === "raw" && s.code.match(/^const (__aba\d+) = page;$/);
    return !(m && all.filter((c) => c.includes(m[1])).length <= 1);
  });
  return r;
}

const noSession = (c: ExportCase) =>
  c.tags.includes("sem-login") || (c.tags.includes("gravado") && !c.tags.includes("auto-login") && /password|senha/i.test(c.script));

export function buildPlan(input: ExportInput, opts: ExportOptions): Plan {
  const warnings: string[] = [];
  const baseUrl = input.baseUrl.replace(/\/+$/, "");
  const loginUrl = input.loginUrl || baseUrl;
  const env = envNames(opts);
  const used = new Map<string, Set<string>>();
  const groupMap = new Map<string, PlannedGroup>();

  const cases = input.cases.filter((c) => opts.includeFailed || !c.lastStatus || c.lastStatus === "PASSED");
  for (const c of cases) {
    const ns = noSession(c);
    const gslug = ns ? "sem_sessao" : slug(c.module || "") || "geral";
    const g =
      groupMap.get(gslug) ||
      ({ slug: gslug, name: ns ? "Sem sessão" : c.module || "Geral", noSession: ns, cases: [] } as PlannedGroup);
    groupMap.set(gslug, g);
    const names = used.get(gslug) || new Set<string>();
    used.set(gslug, names);
    let title = c.title;
    for (let i = 2; names.has(title); i++) title = `${c.title} (${i})`;
    names.add(title);
    const failed = c.lastStatus && c.lastStatus !== "PASSED";
    g.cases.push({
      title,
      tags: c.tags,
      recipe: normalizeRecipe(parseScript(c.script)),
      failedNote: failed && !opts.clientReady ? (c.lastError ? c.lastError.replace(/\s+/g, " ").slice(0, 300) : "-") : undefined,
    });
  }
  const mainProfile =
    (input.profiles.find((p) => ["admin", "padrao"].includes(slug(p.profile))) || input.profiles[0])?.profile || "admin";
  const groups = [...groupMap.values()].sort((a, b) => Number(b.noSession) - Number(a.noSession) || a.slug.localeCompare(b.slug));
  return {
    input,
    opts,
    name: slug(input.projectName) || "projeto",
    baseUrl,
    loginUrl,
    groups,
    profiles: input.profiles,
    mainProfile: slug(mainProfile) || "admin",
    env,
    warnings,
    totalCases: groups.reduce((n, g) => n + g.cases.length, 0),
    uses: {
      a11y: groups.some((g) => g.cases.some((c) => c.recipe.steps.some((s) => s.k === "a11yAudit"))),
      perf: groups.some((g) => g.cases.some((c) => c.recipe.steps.some((s) => s.k === "measurePerf"))),
      responsive: groups.some((g) => g.cases.some((c) => c.recipe.steps.some((s) => s.k === "responsive"))),
    },
  };
}

// ---------- nomes ----------

export function camel(text: string): string {
  const parts = slug(text).split("_").filter(Boolean);
  const s = parts.map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1))).join("");
  const out = s || "elemento";
  return /^\d/.test(out) ? "el" + out[0].toUpperCase() + out.slice(1) : out;
}
export const pascal = (text: string) => {
  const c = camel(text);
  return c[0].toUpperCase() + c.slice(1);
};
export const snake = (text: string) =>
  String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "x";

/** Garante nomes únicos em uma coleção (elemento → seletor). */
export class Registry {
  private bySel = new Map<string, string>();
  private names = new Set<string>();
  constructor(private style: (s: string) => string) {}
  nameFor(selector: string, hint: string): string {
    const known = this.bySel.get(selector);
    if (known) return known;
    const base = this.style(hint);
    let n = base;
    for (let i = 2; this.names.has(n); i++) n = `${base}${i}`;
    this.names.add(n);
    this.bySel.set(selector, n);
    return n;
  }
  entries(): [string, string][] {
    return [...this.bySel.entries()].map(([sel, name]) => [name, sel]);
  }
}
