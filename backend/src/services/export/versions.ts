import type { ExportOptions } from "./options";

/**
 * Bibliotecas dos projetos exportados e suas versões. O padrão é a versão contra a qual o código gerado foi escrito;
 * o usuário pode trocar. O robô não consulta a internet: "mais recente" vale só para npm/pip (a instalação resolve).
 */
export type Eco = "maven" | "npm" | "pip";

export interface Lib {
  id: string;
  label: string;
  eco: Eco;
  /** Maven: "grupo:artefato"; npm/pip: nome do pacote (usado ao comparar com o projeto do cliente) */
  pkg: string;
  def: string;
  suggest: string[];
  when: (o: ExportOptions) => boolean;
}

const java = (o: ExportOptions) => o.framework === "playwright-java" || o.framework === "selenium-java";
const ts = (o: ExportOptions) => o.framework === "playwright" || o.framework === "cypress";

export const LIBS: Lib[] = [
  { id: "playwright-java", label: "Playwright (Java)", eco: "maven", pkg: "com.microsoft.playwright:playwright", def: "1.48.0", suggest: ["1.40.0", "1.44.0", "1.48.0", "1.49.0", "1.50.0"], when: (o) => o.framework === "playwright-java" },
  { id: "selenium-java", label: "Selenium (Java)", eco: "maven", pkg: "org.seleniumhq.selenium:selenium-java", def: "4.25.0", suggest: ["4.15.0", "4.20.0", "4.25.0", "4.27.0", "4.28.1"], when: (o) => o.framework === "selenium-java" },
  { id: "junit5", label: "JUnit 5", eco: "maven", pkg: "org.junit.jupiter:junit-jupiter", def: "5.11.3", suggest: ["5.10.3", "5.11.3", "5.11.4"], when: (o) => java(o) && o.runner === "junit5" },
  { id: "testng", label: "TestNG", eco: "maven", pkg: "org.testng:testng", def: "7.10.2", suggest: ["7.8.0", "7.9.0", "7.10.2"], when: (o) => java(o) && o.runner === "testng" },
  { id: "cucumber-jvm", label: "Cucumber (JVM)", eco: "maven", pkg: "io.cucumber:cucumber-java", def: "7.20.1", suggest: ["7.14.0", "7.18.0", "7.20.1"], when: (o) => java(o) && o.style === "bdd" },
  { id: "dotenv-java", label: "dotenv-java", eco: "maven", pkg: "io.github.cdimascio:dotenv-java", def: "3.0.0", suggest: ["3.0.0"], when: java },
  { id: "playwright-ts", label: "Playwright (TypeScript)", eco: "npm", pkg: "@playwright/test", def: "^1.48.0", suggest: ["latest", "^1.48.0"], when: (o) => o.framework === "playwright" },
  { id: "cucumber-js", label: "Cucumber (JS)", eco: "npm", pkg: "@cucumber/cucumber", def: "^11.0.0", suggest: ["latest", "^10.0.0", "^11.0.0"], when: (o) => o.framework === "playwright" && o.style === "bdd" },
  { id: "cypress", label: "Cypress", eco: "npm", pkg: "cypress", def: "^13.15.0", suggest: ["latest", "^13.15.0"], when: (o) => o.framework === "cypress" },
  { id: "typescript", label: "TypeScript", eco: "npm", pkg: "typescript", def: "^5.5.0", suggest: ["latest", "^5.5.0"], when: ts },
  { id: "pytest-playwright", label: "pytest-playwright", eco: "pip", pkg: "pytest-playwright", def: ">=0.5", suggest: ["latest", ">=0.5"], when: (o) => o.framework === "playwright-python" },
  { id: "pytest", label: "pytest", eco: "pip", pkg: "pytest", def: ">=8.0", suggest: ["latest", ">=8.0"], when: (o) => o.framework === "playwright-python" },
];

const SAFE = /^[\w.\-^~<>=*, ]{1,24}$/;

/** Aceita só ids conhecidos e valores sem caracteres estranhos. */
export function normalizeVersions(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const lib of LIBS) {
    const raw = String((input as Record<string, unknown>)[lib.id] ?? "").trim();
    if (!raw || !SAFE.test(raw)) continue;
    if (lib.eco === "maven" && !/^\d[\w.\-]*$/.test(raw)) continue; // Maven não tem "latest" confiável
    out[lib.id] = raw;
  }
  return out;
}

let current: Record<string, string> = {};
export const setVersions = (v: Record<string, string> | undefined) => { current = v || {}; };

/** Versão bruta escolhida (ou o padrão). */
export function chosen(id: string): string {
  const lib = LIBS.find((l) => l.id === id)!;
  return current[id] || lib.def;
}

/** Valor para package.json: "1.49.0" vira versão exata; "^1.2" e "latest" ficam como estão. */
export function npmVer(id: string): string {
  return chosen(id);
}

/** Sufixo para requirements.txt: "8.3.0" → "==8.3.0"; "latest" → sem trava. */
export function pipSpec(id: string): string {
  const v = chosen(id);
  if (v === "latest") return "";
  return /^\d/.test(v) ? `==${v}` : v;
}

/** Bibliotecas que valem para as opções escolhidas, com a versão em uso. */
export function libsFor(o: ExportOptions): { lib: Lib; version: string }[] {
  return LIBS.filter((l) => l.when(o)).map((lib) => ({ lib, version: chosen(lib.id) }));
}

/** Maven: versão do junit-platform-suite acompanha o JUnit 5 (5.11.3 → 1.11.3). */
export function suiteVersion(): string {
  const m = chosen("junit5").match(/^5\.(\d+\.\d+)/);
  return m ? `1.${m[1]}` : "1.11.3";
}

export function compareVersions(a: string, b: string): number {
  const n = (v: string) => (v.match(/\d+/g) || []).slice(0, 3).map(Number);
  const x = n(a);
  const y = n(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}
