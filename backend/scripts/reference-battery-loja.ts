/**
 * Bateria 2: loja com login e perfis, tabelas e SPA. Mede se o robô:
 *  - entra com login e percorre a SPA (achando o erro de API da tela Estoque);
 *  - acusa os 3 bugs de tabela em /produtos e NÃO acusa a tabela correta (/pedidos);
 *  - percebe que o perfil comum abre /admin/usuarios (e que /admin/config está protegida).
 */
import { spawn } from "child_process";
import path from "path";
import { chromium } from "playwright";

const loja = require("../reference/loja.cjs");
const PORT = 4700 + Math.floor(Math.random() * 250);

if (process.env.CHROMIUM_PATH) {
  const orig = chromium.launch.bind(chromium);
  (chromium as any).launch = (o: any = {}) => orig({ ...o, executablePath: process.env.CHROMIUM_PATH, args: [...(o.args || []), "--no-sandbox", "--headless=new"] });
}

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, "../reference/loja.cjs"), String(PORT)], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const base = `http://127.0.0.1:${PORT}`;
  const result: Record<string, unknown> = {};
  let pass = true;
  try {
    const { runExploratoryCrawl } = await import("../src/services/exploratory.service");
    const { probeAccess, compareAccess } = await import("../src/services/access-matrix.service");
    const res = await runExploratoryCrawl(base, {
      maxPages: 20, deep: true, collectStructure: true, maxCrawlMs: 150000,
      auth: { loginUrl: `${base}/login`, username: loja.CREDS.admin.email, password: loja.CREDS.admin.senha },
    });
    const pathOf = (u: string) => new URL(u).pathname;
    const pages = res.pages.map((p) => pathOf(p.url));
    result.authMessage = res.authMessage;
    result.pages = pages;

    // tabelas
    const issuesOf = (p: string) => (res.pages.find((x) => pathOf(x.url) === p)?.tableIssues || []).map((i) => i.message);
    const tableFound = loja.PLANTED_TABLE.filter((b: any) => issuesOf(b.path).some((m) => b.re.test(m))).map((b: any) => b.id);
    const tableMissed = loja.PLANTED_TABLE.map((b: any) => b.id).filter((id: string) => !tableFound.includes(id));
    const tableFalse = loja.CLEAN_TABLE_PAGES.filter((p: string) => issuesOf(p).length > 0).map((p: string) => `${p}: ${issuesOf(p)[0]}`);
    result.tableFound = tableFound; result.tableMissed = tableMissed; result.tableFalse = tableFalse;
    if (!res.pages.some((p) => pathOf(p.url) === "/pedidos" && (p.tablesFound || 0) > 0)) { tableFalse.push("não achou a tabela de /pedidos"); }

    // SPA: erro de API na tela "Estoque" (descoberta por clique)
    const apiErrs = res.pages.flatMap((p) => [...(p.apiErrors || []), ...(p.interactions || []).flatMap((i) => i.apiErrors || [])]);
    const spaFound = apiErrs.some((e: any) => String(e.url).includes(loja.PLANTED_SPA.url) && e.status === loja.PLANTED_SPA.status);
    result.spaFound = spaFound;

    // permissões: admin x comum x anônimo
    const paths = [...new Set(pages)].filter((p) => p !== "/login");
    const asAdmin = await probeAccess(base, { loginUrl: `${base}/login`, username: loja.CREDS.admin.email, password: loja.CREDS.admin.senha }, paths);
    const asComum = await probeAccess(base, { loginUrl: `${base}/login`, username: loja.CREDS.comum.email, password: loja.CREDS.comum.senha }, paths);
    const anon = await probeAccess(base, undefined, paths);
    const acc = compareAccess("admin", { admin: asAdmin, comum: asComum, "anônimo": anon }, paths);
    const accFound = acc.findings.some((f) => f.severity === "alto" && loja.PLANTED_ACCESS.re.test(f.message));
    const accFalse = acc.findings.filter((f) => /admin\/config/.test(f.message) && /comum/.test(f.message)).map((f) => f.message);
    const anonFalse = acc.findings.filter((f) => /abre SEM login/.test(f.message)).map((f) => f.message);
    result.accessFound = accFound; result.accessFalse = accFalse; result.anonFalse = anonFalse;
    result.states = Object.fromEntries(acc.matrix.map((m) => [m.path, m.states]));

    pass = res.pages.length >= 6 && tableMissed.length === 0 && tableFalse.length === 0 && spaFound && accFound && accFalse.length === 0 && anonFalse.length === 0;
  } finally {
    server.kill();
  }
  console.log(JSON.stringify(result, null, 2));
  console.log(pass ? "BATERIA LOJA OK" : "BATERIA LOJA FALHOU");
  process.exitCode = pass ? 0 : 1;
}
main().then(() => process.exit(process.exitCode || 0));
