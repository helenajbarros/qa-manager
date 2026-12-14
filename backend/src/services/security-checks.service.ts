import { chromium } from "playwright";
import { AuthConfig, performLogin } from "./exploratory.service";
import { patchContext } from "./browser-compat";

/**
 * Verificações de segurança básicas e NÃO destrutivas (só GET): cabeçalhos, cookies e XSS refletido.
 * Use apenas em sistemas seus ou com autorização (ideal: homologação).
 */
export interface SecurityFinding {
  severity: "alto" | "médio" | "baixo";
  where: string;
  message: string;
}

export function analyzeHeaders(headers: Record<string, string>, isHttps: boolean, where: string): SecurityFinding[] {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const out: SecurityFinding[] = [];
  if (!h["content-security-policy"]) out.push({ severity: "médio", where, message: "Falta o cabeçalho Content-Security-Policy (reduz o dano de XSS)." });
  if (!h["x-frame-options"] && !/frame-ancestors/i.test(h["content-security-policy"] || "")) out.push({ severity: "médio", where, message: "Sem proteção contra clickjacking (X-Frame-Options ou CSP frame-ancestors)." });
  if (!/nosniff/i.test(h["x-content-type-options"] || "")) out.push({ severity: "baixo", where, message: "Falta X-Content-Type-Options: nosniff." });
  if (isHttps && !h["strict-transport-security"]) out.push({ severity: "médio", where, message: "HTTPS sem Strict-Transport-Security (HSTS)." });
  if (!h["referrer-policy"]) out.push({ severity: "baixo", where, message: "Falta o cabeçalho Referrer-Policy." });
  if (/express|php|asp\.net|apache\/\d|nginx\/\d/i.test(`${h["x-powered-by"] || ""} ${h["server"] || ""}`)) out.push({ severity: "baixo", where, message: `Revela tecnologia/versão do servidor (${h["x-powered-by"] || h["server"]}).` });
  return out;
}

export function analyzeCookies(cookies: { name: string; httpOnly: boolean; secure: boolean; sameSite?: string }[], isHttps: boolean): SecurityFinding[] {
  const out: SecurityFinding[] = [];
  for (const c of cookies) {
    const sessionLike = /sess|token|auth|jwt|sid/i.test(c.name);
    if (sessionLike && !c.httpOnly) out.push({ severity: "alto", where: `cookie ${c.name}`, message: "Cookie de sessão sem HttpOnly (JavaScript consegue ler)." });
    if (isHttps && !c.secure) out.push({ severity: "médio", where: `cookie ${c.name}`, message: "Cookie sem a flag Secure em site HTTPS." });
    if (sessionLike && (!c.sameSite || c.sameSite === "None")) out.push({ severity: "médio", where: `cookie ${c.name}`, message: "Cookie de sessão sem SameSite (risco de CSRF)." });
  }
  return out;
}

const PROBE = "<qa-xss-probe>x</qa-xss-probe>";

export async function runSecurityChecks(baseUrl: string, auth: AuthConfig | undefined, paths: string[]): Promise<SecurityFinding[]> {
  const findings: SecurityFinding[] = [];
  const isHttps = baseUrl.startsWith("https:");
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  try {
    const context = await patchContext(await browser.newContext());
    if (auth) {
      const r = await performLogin(context, auth);
      if (/falhou|erro/i.test(r.message)) throw new Error(r.message);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const first = paths[0] || "/";
    const resp = await page.goto(new URL(first, baseUrl).href, { waitUntil: "domcontentloaded" });
    if (resp) findings.push(...analyzeHeaders(await resp.allHeaders(), isHttps, first));
    findings.push(...analyzeCookies(await context.cookies(), isHttps));
    // XSS refletido: parâmetros comuns de busca/filtro em cada tela (GET, sem alterar dados)
    for (const p of paths.slice(0, 25)) {
      for (const param of ["q", "search", "busca", "s", "query"]) {
        const url = new URL(p, baseUrl);
        url.searchParams.set(param, PROBE);
        await page.goto(url.href, { waitUntil: "domcontentloaded" }).catch(() => {});
        const reflected = await page.evaluate(() => !!document.querySelector("qa-xss-probe")).catch(() => false);
        if (reflected) {
          findings.push({ severity: "alto", where: `${p}?${param}=`, message: "Texto do parâmetro foi inserido como HTML sem escape (XSS refletido). Um atacante pode executar JavaScript no navegador da vítima." });
          break;
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  // remove repetidos
  const seen = new Set<string>();
  return findings.filter((f) => (seen.has(f.where + f.message) ? false : (seen.add(f.where + f.message), true)));
}
