// Teste do relatório de defeitos: texto vindo do sistema testado não pode virar HTML ativo. Rode: npm run check:reports (na pasta frontend)
const fs = require("fs");
const ts = require("typescript");
const src = fs.readFileSync("src/exports/bugReport.ts", "utf8");
const shared = fs.readFileSync("src/exports/shared.ts", "utf8");
const helpers = shared.slice(shared.indexOf("/** Escapa texto que vem de fora"));
const helperJs = ts.transpileModule(helpers, { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText;
const H = {}; new Function("exports", helperJs)(H);
let html = "";
const evil = {
  id: 7, title: '[Mod] <img src=x onerror=alert(1)> título', module: "M<b>x</b>", version: "1.0", severity: "high", status: "open",
  environment: "https://hom.test", created_by: "<script>1</script>", created_at: "2026-11-27", tracker_url: "javascript:alert(1)",
  description: "RESUMO\nlinha 2 com <script>alert(2)</script>\n\nMEDIÇÕES DA TELA\n  - 18 - ART: eventos=1842\n  - 5 - Docs: eventos=1824",
};
const ok = { id: 8, title: "Normal", module: "Login", severity: "low", status: "fixed", environment: "prod", created_at: "2026-11-26", tracker_url: "https://clickup.test/t/1", description: "ok" };
const stub = {
  fetchData: async () => ({ bugs: [evil, ok] }), fetchDashboard: async () => ({}), applyExportFilters: (d) => ({ data: d }),
  SL: {}, SVL: {}, fd: (x) => String(x || ""), envLabel: (e) => (e && e.trim() ? e.trim() : "Não informado"), filterLabel: () => "", resolutionDays: () => null,
  openReport: (h) => { html = h; }, esc: H.esc, escBr: H.escBr, safeUrl: H.safeUrl,
};
const js = ts.transpileModule(src, { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)((n) => stub, mod, mod.exports);
mod.exports.exportBugReport("Proj", 1, {}).then(() => {
  const body = html.split("Detalhamento dos Bugs")[1] || "";
  const checks = {
    "sem <img> ativo": !/<img src=x/.test(html),
    "sem <script> do bug": !/<script>alert|<script>1/.test(html),
    "texto escapado visível": body.includes("&lt;img src=x onerror=alert(1)&gt;"),
    "quebras de linha preservadas": body.includes("RESUMO<br>linha 2"),
    "medições em linhas separadas": body.includes("MEDIÇÕES DA TELA<br>  - 18 - ART: eventos=1842<br>  - 5 - Docs: eventos=1824"),
    "javascript: não vira link": !/href="javascript:/i.test(html),
    "link https preservado": body.includes('href="https://clickup.test/t/1"'),
    "bug normal intacto": body.includes("Normal") && body.includes("Login"),
    "módulo escapado": body.includes("M&lt;b&gt;x&lt;/b&gt;"),
  };
  console.log(JSON.stringify(checks, null, 1));
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
}).catch((e) => { console.log("ERRO", e.message); process.exit(2); });
