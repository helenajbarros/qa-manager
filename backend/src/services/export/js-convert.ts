import ts from "typescript";
import { ExportOptions } from "./options";

/** Ferramentas cujo projeto exportado pode sair em JavaScript. */
export const JS_CAPABLE = ["playwright", "cypress"];

/**
 * Converte o projeto TypeScript gerado em JavaScript (ES modules): tira os tipos com o compilador do TypeScript,
 * renomeia .ts → .js, ajusta imports, configs e scripts e remove o que só existe por causa do TypeScript.
 */
export function toJavaScript(files: Map<string, string>, opts: ExportOptions): Map<string, string> {
  const out = new Map<string, string>();
  const names = new Set(files.keys());
  const renamed = (p: string) => (p.endsWith(".ts") ? p.slice(0, -3) + ".js" : p);
  const dirs = new Set<string>();
  for (const p of names) { const parts = p.split("/"); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/")); }

  const fixSpecs = (code: string, from: string): string => {
    const base = from.split("/").slice(0, -1);
    const resolve = (spec: string): string => {
      if (!spec.startsWith(".") || /\.(js|json|mjs|cjs)$/.test(spec)) return spec;
      const parts = [...base];
      for (const seg of spec.split("/")) { if (seg === "." || seg === "") continue; if (seg === "..") parts.pop(); else parts.push(seg); }
      const target = parts.join("/");
      if (names.has(target + ".ts") || names.has(target + ".js")) return spec + ".js";
      if (dirs.has(target)) return spec.replace(/\/$/, "") + "/index.js";
      return spec;
    };
    return code
      .replace(/(\bfrom\s+)(['"])(\.[^'"]*)\2/g, (_m, a, q, s) => `${a}${q}${resolve(s)}${q}`)
      .replace(/(\bimport\s+)(['"])(\.[^'"]*)\2/g, (_m, a, q, s) => `${a}${q}${resolve(s)}${q}`)
      .replace(/(\bimport\()(['"])(\.[^'"]*)\2/g, (_m, a, q, s) => `${a}${q}${resolve(s)}${q}`);
  };
  // nomes de arquivos citados em texto/regex (setup, spec, configs, globs…)
  const fixNames = (s: string) =>
    s
      .replace(/\.(setup|spec|cy|steps?|page)\.ts\b/g, ".$1.js")
      .replace(/\*\.ts\b/g, "*.js")
      .replace(/\b(cypress\.config|playwright\.config|e2e|index|env|session|perf|errors|locators|generators)\.ts\b/g, "$1.js")
      .replace(/\\\.ts\b/g, "\\.js");

  for (const [p, c] of files) {
    if (p === "tsconfig.json") continue;
    if (p.endsWith(".ts")) {
      let js = ts.transpileModule(fixSpecs(c, p), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: false, newLine: ts.NewLineKind.LineFeed, verbatimModuleSyntax: false, importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove },
      }).outputText;
      js = fixNames(js);
      out.set(renamed(p), js);
    } else if (p === "package.json") {
      const pkg = JSON.parse(c);
      pkg.type = "module";
      const dev = pkg.devDependencies || {};
      for (const k of ["typescript", "typescript-eslint", "ts-node"]) delete dev[k];
      for (const k of Object.keys(dev)) if (k.startsWith("@types/")) delete dev[k];
      if (pkg.scripts) delete pkg.scripts.typecheck;
      out.set(p, fixNames(JSON.stringify(pkg, null, 2)) + "\n");
    } else if (p === "eslint.config.mjs") {
      out.set(p, c.replace("import tseslint from 'typescript-eslint';\n", "").replace("  ...tseslint.configs.recommended,\n", "").replace("export default tseslint.config(", "export default [")
          .replace("  js.configs.recommended,\n", "  js.configs.recommended,\n  { rules: { 'no-undef': 'off' } }, // cy, Cypress, process…: globais dos frameworks\n").replace(/\n\);\n$/, "\n];\n").replace(/(ignores: [^\n]*\},)\n/, "$1\n"));
    } else if (p === "cucumber.cjs") {
      out.set(p, c.replace(/\s*requireModule: \[[^\]]*\],?\n/, "\n").replace(/require: \[([^\]]*)\]/, (_m, g) => `import: [${fixNames(g)}]`));
    } else if (/\.(md|ya?ml|json|feature|mjs)$/.test(p) || p === ".gitignore") {
      let t = fixNames(c);
      if (p.endsWith(".md") || p.endsWith(".yml") || p.endsWith(".yaml")) t = t.replace(/^.*npm run typecheck.*\n/gm, "");
      out.set(p, t);
    } else out.set(p, c);
  }
  void opts;
  return out;
}
