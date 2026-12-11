import { chromium } from "playwright";
import { AuthConfig, performLogin } from "./exploratory.service";
import { patchContext } from "./browser-compat";

/**
 * Teste de permissões: abre as telas descobertas com cada perfil (e sem login) e compara.
 * Aponta, por exemplo, "perfil comum abriu /admin/usuarios" ou "tela interna abre sem login".
 */
export type AccessState = "aberta" | "login" | "negada" | "erro";

export interface ProbeResult {
  state: AccessState;
  httpStatus: number;
  finalPath: string;
}

const DENIED = /acesso negado|sem permiss[aã]o|n[aã]o autorizado|forbidden|access denied|not authorized|unauthorized|403/i;
const LOGIN_PATH = /\/(login|signin|sign-in|entrar|auth|acesso)(\/|$|\?)/i;

/** Decide o estado de uma tela a partir do que o navegador viu (função pura). */
export function classifyProbe(requestedPath: string, finalPath: string, httpStatus: number, bodyText: string, hasPasswordField: boolean): AccessState {
  if (httpStatus === 401 || httpStatus === 403) return "negada";
  if (httpStatus >= 500 || httpStatus === 0) return "erro";
  const wentToLogin = finalPath !== requestedPath && LOGIN_PATH.test(finalPath) && !LOGIN_PATH.test(requestedPath);
  if (wentToLogin || (hasPasswordField && !LOGIN_PATH.test(requestedPath) && finalPath !== requestedPath)) return "login";
  if (httpStatus === 404) return "erro";
  if (DENIED.test(bodyText.slice(0, 600))) return "negada";
  return "aberta";
}

export async function probeAccess(baseUrl: string, auth: AuthConfig | undefined, paths: string[], perPageMs = 15000): Promise<Map<string, ProbeResult>> {
  const out = new Map<string, ProbeResult>();
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  try {
    const context = await patchContext(await browser.newContext());
    if (auth) {
      const r = await performLogin(context, auth);
      if (/falhou|erro/i.test(r.message)) throw new Error(r.message);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(perPageMs);
    for (const p of paths) {
      try {
        const resp = await page.goto(new URL(p, baseUrl).href, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
        const finalPath = new URL(page.url()).pathname;
        const body = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
        const hasPwd = (await page.locator("input[type=password]").count().catch(() => 0)) > 0;
        const status = resp?.status() ?? 0;
        out.set(p, { state: classifyProbe(p, finalPath, status, body, hasPwd), httpStatus: status, finalPath });
      } catch {
        out.set(p, { state: "erro", httpStatus: 0, finalPath: p });
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return out;
}

export interface AccessFinding {
  severity: "alto" | "médio" | "info";
  message: string;
}
export interface AccessReport {
  profiles: string[];
  matrix: { path: string; states: Record<string, AccessState> }[];
  findings: AccessFinding[];
}

const ADMINISH = /\/(admin|administra|usuarios?|users?|permiss|perfis|roles?|configura|settings|financeiro|faturamento|auditoria|logs?)(\/|$)/i;
const NONADMIN = /comum|usuario|user|basic|leitor|viewer|guest|visitante|operador|cliente|vendedor/i;

/** Compara os resultados por perfil (o perfil principal é a referência: o que ele vê é o que existe). */
export function compareAccess(mainProfile: string, results: Record<string, Map<string, ProbeResult>>, paths: string[]): AccessReport {
  const profiles = Object.keys(results);
  const matrix = paths.map((path) => ({ path, states: Object.fromEntries(profiles.map((p) => [p, results[p].get(path)?.state || "erro"])) as Record<string, AccessState> }));
  const findings: AccessFinding[] = [];
  for (const row of matrix) {
    const main = row.states[mainProfile];
    if (main !== "aberta") continue;
    for (const p of profiles) {
      if (p === mainProfile || row.states[p] !== "aberta") continue;
      if (p === "anônimo") {
        findings.push({ severity: ADMINISH.test(row.path) ? "alto" : "info", message: `${row.path} abre SEM login. ${ADMINISH.test(row.path) ? "É uma tela sensível: confira a proteção de acesso." : "Confira se esta tela deveria ser pública."}` });
      } else if (ADMINISH.test(row.path) && NONADMIN.test(p)) {
        findings.push({ severity: "alto", message: `Perfil "${p}" conseguiu abrir ${row.path} (tela administrativa). Possível falha de controle de acesso.` });
      } else if (ADMINISH.test(row.path)) {
        findings.push({ severity: "médio", message: `Perfil "${p}" também abre ${row.path}. Confira se este perfil deveria ter esse acesso.` });
      }
    }
  }
  return { profiles, matrix, findings };
}
