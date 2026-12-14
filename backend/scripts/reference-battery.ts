/**
 * Bateria de referência: sobe o sistema com bugs plantados, roda o rastreamento completo do robô
 * e mede quantos bugs ele achou (recall) e se acusou algo que está certo (falsos positivos).
 * Uso: npx tsx scripts/reference-battery.ts   (CHROMIUM_PATH opcional)
 */
import { spawn } from "child_process";
import path from "path";
import { chromium } from "playwright";
// o compilador de casos usa funções do módulo de massa de dados, que importa o banco: aqui o banco não é necessário
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require("module");
const realLoad = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  return /config\/db$/.test(request) ? { prisma: {} } : realLoad.call(this, request, ...rest);
};

const ref = require("../reference/app.cjs") as { PLANTED: any[]; CLEAN_PAGES: string[]; PLANTED_SECURITY: any[]; PLANTED_SMELLS: { path: string; kinds: string[] }[]; PLANTED_ACCESS: any[] };
const PORT = 4600 + Math.floor(Math.random() * 300);

if (process.env.CHROMIUM_PATH) {
  const orig = chromium.launch.bind(chromium);
  (chromium as any).launch = (o: any = {}) =>
    orig({ ...o, executablePath: process.env.CHROMIUM_PATH, args: [...(o.args || []), "--no-sandbox", "--headless=new"] });
}

export interface BatteryScore {
  found: string[];
  missed: string[];
  falsePositives: string[];
  recall: number;
}

export function score(pages: any[], baseUrl: string): BatteryScore {
  const pathOf = (u: string) => { try { return new URL(u, baseUrl).pathname; } catch { return u; } };
  const allApi = pages.flatMap((p) => [
    ...(p.apiErrors || []),
    ...(p.interactions || []).flatMap((i: any) => i.apiErrors || []),
    ...(p.flow || []).flatMap((f: any) => f.apiErrors || []),
  ]);
  const found: string[] = [];
  for (const b of ref.PLANTED) {
    let ok = false;
    if (b.kind === "api") ok = allApi.some((e: any) => String(e.url).includes(b.match.url) && e.status === b.match.status);
    if (b.kind === "console") ok = pages.some((p) => pathOf(p.url) === b.match.page && (p.consoleErrors || []).some((c: string) => c.includes(b.match.text)));
    if (b.kind === "page404") ok = pages.some((p) => pathOf(p.url) === b.match.page && ((p.httpErrors || []).some((h: any) => h.status === 404) || /não encontrado|404/i.test(p.title || "")));
    (ok ? found : []).push(b.id);
  }
  const falsePositives: string[] = [];
  for (const p of pages) {
    if (!ref.CLEAN_PAGES.includes(pathOf(p.url))) continue;
    const errs = [...(p.consoleErrors || []), ...(p.httpErrors || []), ...(p.apiErrors || [])];
    if (errs.length) falsePositives.push(`${pathOf(p.url)}: ${JSON.stringify(errs[0]).slice(0, 80)}`);
  }
  const missed = ref.PLANTED.map((b) => b.id).filter((id) => !found.includes(id));
  return { found, missed, falsePositives, recall: found.length / ref.PLANTED.length };
}

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, "../reference/app.cjs"), String(PORT)], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  try {
    const { runExploratoryCrawl } = await import("../src/services/exploratory.service");
    const base = `http://127.0.0.1:${PORT}`;
    const res = await runExploratoryCrawl(base, { maxPages: 15, deep: true, fillAndAdvance: true, collectStructure: true, maxCrawlMs: 120000 });
    const s = score(res.pages, base);
    // segurança e permissões
    const paths = [...new Set(res.pages.map((p) => new URL(p.url).pathname))];
    const { runSecurityChecks } = await import("../src/services/security-checks.service");
    const { probeAccess, compareAccess } = await import("../src/services/access-matrix.service");
    const sec = await runSecurityChecks(base, undefined, paths);
    const secFound = ref.PLANTED_SECURITY.filter((b) => sec.some((f) => b.re.test(f.message))).map((b) => b.id);
    const secMissed = ref.PLANTED_SECURITY.map((b) => b.id).filter((id) => !secFound.includes(id));
    const anon = await probeAccess(base, undefined, paths);
    const acc = compareAccess("principal", { principal: anon, "anônimo": anon }, paths);
    const accFound = ref.PLANTED_ACCESS.filter((b) => acc.findings.some((f) => b.re.test(f.message))).map((b) => b.id);
    const accMissed = ref.PLANTED_ACCESS.map((b) => b.id).filter((id) => !accFound.includes(id));
    // conteúdo quebrado: texto da tela + o teste de regressão gerado executado no navegador
    const { findSmells, smellScript } = await import("../src/services/screen-smells");
    const { checkRules } = await import("../src/services/rules-engine");
    const smellMissed: string[] = [];
    const smellFalse: string[] = [];
    for (const p of res.pages) {
      const path_ = new URL(p.url).pathname;
      const kinds = [...findSmells(p.text || ""), ...checkRules(p.text || "", ["o desconto máximo é 10%"])].map((x) => x.kind);
      const planted = ref.PLANTED_SMELLS.find((x) => x.path === path_);
      for (const k of planted?.kinds || []) if (!kinds.includes(k)) smellMissed.push(`${path_}:${k}`);
      if (!planted && kinds.length) smellFalse.push(`${path_}:${kinds.join(",")}`);
    }
    const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
    const runSmellTest = async (p_: string): Promise<boolean> => {
      const page = await (await browser.newContext()).newPage();
      const expectFn = (a: unknown) => ({ toBe(e: unknown) { if (a !== e) throw new Error(String(a)); } });
      try {
        // eslint-disable-next-line no-new-func
        await new Function("page", "expect", "BASE_URL", "stepShot", `return (async () => { ${smellScript(p_)}\n })();`)(page, expectFn, base, async () => {});
        return true;
      } catch { return false; } finally { await page.close(); }
    };
    const smellTestOnBad = await runSmellTest("/carrinho");
    const smellTestOnGood = await runSmellTest("/ajuda");
    await browser.close();
    if (smellTestOnBad) smellMissed.push("teste de regressão de /carrinho passou (deveria falhar)");
    if (!smellTestOnGood) smellFalse.push("teste de regressão de /ajuda falhou (deveria passar)");
    // casos manuais em português: compila, executa no navegador e confere o veredito
    const { compileCase, buildKnowledge } = await import("../src/services/case-compiler.service");
    const kb = buildKnowledge(res.pages, base);
    const run = async (steps: { action: string; expected: string }[]): Promise<{ compiled: boolean; passed: boolean }> => {
      const r = compileCase({ title: "manual", steps }, kb, new Map(), base);
      if (!r.ok) return { compiled: false, passed: false };
      const b2 = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
      const page = await (await b2.newContext()).newPage();
      const expectFn = (a: unknown) => ({ toBe(e: unknown) { if (a !== e) throw new Error(String(a)); } });
      try {
        // eslint-disable-next-line no-new-func
        await new Function("page", "expect", "BASE_URL", "stepShot", `return (async () => { ${r.script}\n })();`)(page, expectFn, base, async () => {});
        return { compiled: true, passed: true };
      } catch (e: any) { if (process.env.DEBUG_BATTERY) console.log('CASO FALHOU:', e.message, '\n', r.script); return { compiled: true, passed: false }; } finally { await b2.close(); }
    };
    const bugCase = await run([{ action: "Acessar Clientes", expected: "" }, { action: "Preencher o campo Nome completo com 'Maria'", expected: "" }, { action: "Clicar em Salvar", expected: "Aparece 'Cliente salvo'" }]);
    const okCase = await run([{ action: "Acessar Ajuda", expected: "Aparece 'Perguntas frequentes'" }]);
    const manualOk = bugCase.compiled && !bugCase.passed && okCase.compiled && okCase.passed;
    console.log(JSON.stringify({ pages: res.pages.length, ...s, manualBugCase: bugCase, manualOkCase: okCase, smellMissed, smellFalse, securityFound: secFound, securityMissed: secMissed, accessFound: accFound, accessMissed: accMissed }, null, 2));
    const pass = s.recall === 1 && s.falsePositives.length === 0 && secMissed.length === 0 && accMissed.length === 0 && smellMissed.length === 0 && smellFalse.length === 0 && manualOk;
    console.log(pass ? "BATERIA OK" : "BATERIA FALHOU");
    process.exitCode = pass ? 0 : 1;
  } finally {
    server.kill();
  }
}
if (require.main === module) main().then(() => process.exit(process.exitCode || 0));
