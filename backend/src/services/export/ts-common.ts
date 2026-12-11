import { js } from "../recording-builder.service";
import { Plan, Val } from "./plan";
import { ALL_GEN_NAMES, camelName } from "../br-docs";
import { docsTs, docsTsPre } from "./doc-gens";

export const j = (s: string) => js(s);

/** Valor → expressão TypeScript/JavaScript. */
export function tsValue(v: Val): string {
  if (v.t === "lit") return j(v.s);
  if (v.t === "cred") return `cred(${j(v.profile)}, ${j(v.field === "usuario" ? "username" : "password")})`;
  if ((ALL_GEN_NAMES as readonly string[]).includes(v.name)) return `data.${camelName(v.name)}()`;
  return { cpf: "data.cpf()", cnpj: "data.cnpj()", email: "data.uniqueEmail()", user: "data.uniqueUser()", timestamp: "String(Date.now())" }[v.name as "cpf" | "cnpj" | "email" | "user" | "timestamp"];
}

export function usesData(code: string): boolean {
  return /\bdata\./.test(code);
}
export function usesCred(code: string): boolean {
  return /\bcred\(/.test(code);
}

export function envTs(plan: Plan): string {
  const e = plan.env;
  return `import 'dotenv/config';

export const BASE_URL = (process.env.BASE_URL || ${j(plan.baseUrl)}).replace(/\\/+$/, '');
export const LOGIN_URL = process.env.LOGIN_URL || ${j(plan.loginUrl)};
export const DEFAULT_PROFILE = process.env.${e.defaultProfile} || ${j(plan.mainProfile)};

const PREFIX = ${j(e.prefix)};
const FIELD = { username: ${j(e.userField)}, password: ${j(e.passField)} } as const;

/** Reads a profile credential from the environment: cred('admin', 'password'). */
export function cred(profile: string, field: 'username' | 'password'): string {
  const name = profile.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const key = [PREFIX, name, FIELD[field]].filter(Boolean).join('_');
  const value = process.env[key];
  if (!value) throw new Error(\`Set \${key} in the .env file\`);
  return value;
}
`;
}

export function generatorsTs(): string {
  return `/** Test data that changes on every run (avoids "already registered"). */
const rnd = (n = 8): string => Math.random().toString(36).slice(2, 2 + n);

function digits(n: number): number[] {
  return Array.from({ length: n }, () => Math.floor(Math.random() * 10));
}

function checkDigit(nums: number[], weights: number[]): number {
  const sum = nums.reduce((acc, d, i) => acc + d * weights[i], 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

${docsTsPre()}export const data = {
  cpf(): string {
    const base = digits(9);
    const d1 = checkDigit(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = checkDigit([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const s = [...base, d1, d2].join('');
    return \`\${s.slice(0, 3)}.\${s.slice(3, 6)}.\${s.slice(6, 9)}-\${s.slice(9)}\`;
  },
  cnpj(): string {
    const base = [...digits(8), 0, 0, 0, 1];
    const d1 = checkDigit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = checkDigit([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const s = [...base, d1, d2].join('');
    return \`\${s.slice(0, 2)}.\${s.slice(2, 5)}.\${s.slice(5, 8)}/\${s.slice(8, 12)}-\${s.slice(12)}\`;
  },
${docsTs()}  uniqueEmail: (): string => \`qa.\${rnd()}@example.com\`,
  uniqueUser: (): string => \`qa_\${rnd()}\`,
};
`;
}

export function tsconfig(plan: Plan, include: string[], extra: Record<string, unknown> = {}): string {
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "commonjs",
          lib: ["ES2022", "DOM"],
          strict: plan.opts.quality,
          esModuleInterop: true,
          skipLibCheck: true,
          forceConsistentCasingInFileNames: true,
          noEmit: true,
          types: ["node"],
          ...extra,
        },
        include,
      },
      null,
      2
    ) + "\n"
  );
}

export function qualityFiles(plan: Plan, ignores: string[]): Map<string, string> {
  const f = new Map<string, string>();
  if (!plan.opts.quality) return f;
  f.set(
    "eslint.config.mjs",
    `import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ${JSON.stringify(ignores)} },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
`
  );
  f.set(".prettierrc.json", JSON.stringify({ singleQuote: true, printWidth: 100, trailingComma: "all", semi: true }, null, 2) + "\n");
  f.set(".prettierignore", "*.md\nnode_modules\nplaywright-report\ntest-results\n.auth\npackage-lock.json\n");
  f.set(".editorconfig", "root = true\n\n[*]\nindent_style = space\nindent_size = 2\nend_of_line = lf\ninsert_final_newline = true\ncharset = utf-8\n");
  return f;
}

export const QUALITY_DEV_DEPS = {
  "@eslint/js": "^9.0.0",
  eslint: "^9.0.0",
  prettier: "^3.3.0",
  "typescript-eslint": "^8.0.0",
};

export function qualityScripts(): Record<string, string> {
  return {
    typecheck: "tsc --noEmit",
    lint: "eslint .",
    "lint:fix": "eslint . --fix",
    format: "prettier --write .",
    "format:check": "prettier --check .",
  };
}

export function ciWorkflow(plan: Plan, steps: { setup: string[]; run: string; artifact: string }): string {
  const e = plan.env;
  const envLines = [
    "BASE_URL: ${{ secrets.BASE_URL }}",
    "LOGIN_URL: ${{ secrets.LOGIN_URL }}",
    `${e.defaultProfile}: \${{ secrets.${e.defaultProfile} }}`,
    ...plan.profiles.flatMap((p) => [`${e.user(p.profile)}: \${{ secrets.${e.user(p.profile)} }}`, `${e.pass(p.profile)}: \${{ secrets.${e.pass(p.profile)} }}`]),
  ];
  const isPy = steps.run.includes("pytest") || steps.run.startsWith("mvn");
  return `name: E2E
on:
  workflow_dispatch:
  pull_request:
  schedule:
    - cron: '0 9 * * 1-5'
jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
${steps.setup.map((s) => "      " + s).join("\n")}
${plan.opts.quality && !isPy ? "      - run: npm run typecheck\n      - run: npm run lint\n" : ""}      - run: ${steps.run}
        env:
${envLines.map((l) => "          " + l).join("\n")}
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: report
          path: ${steps.artifact}
`;
}

/** Tempos de carregamento reais da página (Navigation Timing). */
export function perfTs(pkg: "@playwright/test" | "playwright"): string {
  return `import type { Page } from '${pkg}';

export interface PerfResult {
  ttfb: number;
  domContentLoaded: number;
  load: number;
  transferKB: number;
}

/** Page load timings in ms (Navigation Timing API). */
export async function measurePerf(page: Page): Promise<PerfResult> {
  await page.waitForLoadState('load');
  return page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (!n) return { ttfb: 0, domContentLoaded: 0, load: 0, transferKB: 0 };
    return {
      ttfb: Math.round(n.responseStart),
      domContentLoaded: Math.round(n.domContentLoadedEventEnd),
      load: Math.round(n.loadEventEnd),
      transferKB: Math.round((n.transferSize || 0) / 1024),
    };
  });
}
`;
}
