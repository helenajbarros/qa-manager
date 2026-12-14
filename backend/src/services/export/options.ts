import { slug } from "../test-data.service";
import { normalizeVersions } from "./versions";

export type Framework = "playwright" | "cypress" | "playwright-python" | "playwright-java" | "selenium-java";
export type Style = "simple" | "pom" | "bdd";
export type Lang = "pt" | "en";

export interface ExportOptions {
  framework: Framework;
  style: Style;
  /** idioma do README, comentários, Gherkin e mensagens do projeto exportado */
  language: Lang;
  /** prefixo das variáveis de ambiente (ex.: "QA" → QA_ADMIN_PASSWORD). Vazio = sem prefixo */
  envPrefix: string;
  /** nomes das variáveis: pt → USUARIO/SENHA, en → USERNAME/PASSWORD */
  envStyle: Lang;
  /** "generated": CPF/e-mail novos a cada execução; "fixed": valores fixos gravados na exportação */
  testData: "generated" | "fixed";
  /** inclui testes que falharam na última rodada (com aviso no código) */
  includeFailed: boolean;
  /** entrega ao cliente: sem comentários "falhou na última rodada", sem resultado da plataforma no README e sem o arquivo de resultado */
  clientReady: boolean;
  extras: {
    readme: boolean;
    ci: boolean;
    /** RESULTADO-DA-PLATAFORMA.md com o resumo da última rodada */
    report: boolean;
    /** vídeo/print/trace habilitados na configuração do projeto exportado */
    evidence: boolean;
  };
  /** ESLint + Prettier + TypeScript estrito (só para projetos TS) */
  quality: boolean;
  /** linguagem do projeto exportado (Playwright/Cypress): TypeScript (padrão) ou JavaScript */
  scriptLang: "ts" | "js";
  /** executor dos testes Java: JUnit 5 (padrão) ou TestNG */
  runner: "junit5" | "testng";
  /** versões escolhidas (id da biblioteca → versão); vazio = padrão */
  versions: Record<string, string>;
}

export const DEFAULT_OPTIONS: ExportOptions = {
  framework: "playwright",
  style: "simple",
  language: "pt",
  envPrefix: "PERFIL",
  envStyle: "pt",
  testData: "generated",
  includeFailed: true,
  clientReady: true,
  extras: { readme: true, ci: true, report: true, evidence: true },
  quality: true,
  scriptLang: "ts",
  runner: "junit5",
  versions: {},
};

export const FRAMEWORKS: { id: Framework; label: string; language: string; styles: Style[] }[] = [
  { id: "playwright", label: "Playwright", language: "TypeScript", styles: ["simple", "pom", "bdd"] },
  { id: "cypress", label: "Cypress", language: "TypeScript", styles: ["simple", "pom", "bdd"] },
  { id: "playwright-python", label: "Playwright", language: "Python (pytest)", styles: ["simple", "pom"] },
  { id: "playwright-java", label: "Playwright", language: "Java (Maven)", styles: ["simple", "pom", "bdd"] },
  { id: "selenium-java", label: "Selenium", language: "Java (Maven)", styles: ["simple", "pom", "bdd"] },
];

/** Aceita qualquer entrada (corpo de requisição) e devolve opções válidas. */
export function normalizeOptions(input: any = {}): ExportOptions {
  const d = DEFAULT_OPTIONS;
  const fw = FRAMEWORKS.find((f) => f.id === input?.framework) || FRAMEWORKS[0];
  const style: Style = fw.styles.includes(input?.style) ? input.style : "simple";
  const language: Lang = input?.language === "en" ? "en" : "pt";
  const envStyle: Lang = input?.envStyle === "en" ? "en" : input?.envStyle === "pt" ? "pt" : language === "en" ? "en" : d.envStyle;
  let prefix = d.envPrefix;
  if (typeof input?.envPrefix === "string") {
    prefix = input.envPrefix.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20);
  } else if (envStyle === "en") prefix = "QA";
  const bool = (v: any, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    framework: fw.id,
    style,
    language,
    envPrefix: prefix,
    envStyle,
    testData: input?.testData === "fixed" ? "fixed" : "generated",
    includeFailed: bool(input?.includeFailed, d.includeFailed),
    clientReady: bool(input?.clientReady, d.clientReady),
    extras: {
      readme: bool(input?.extras?.readme, d.extras.readme),
      ci: bool(input?.extras?.ci, d.extras.ci),
      report: bool(input?.extras?.report, d.extras.report),
      evidence: bool(input?.extras?.evidence, d.extras.evidence),
    },
    quality: bool(input?.quality, d.quality),
    scriptLang: input?.scriptLang === "js" && (fw.id === "playwright" || fw.id === "cypress") ? "js" : "ts",
    runner: input?.runner === "testng" ? "testng" : "junit5",
    versions: normalizeVersions(input?.versions),
  };
}

/** Nomes de variáveis de ambiente do projeto exportado. */
export function envNames(o: ExportOptions) {
  const join = (...p: string[]) => p.filter(Boolean).join("_");
  const U = (s: string) => slug(s).toUpperCase();
  return {
    prefix: o.envPrefix,
    userField: o.envStyle === "en" ? "USERNAME" : "USUARIO",
    passField: o.envStyle === "en" ? "PASSWORD" : "SENHA",
    defaultProfile: join(o.envPrefix, o.envStyle === "en" ? "DEFAULT" : "PADRAO"),
    user: (profile: string) => join(o.envPrefix, U(profile), o.envStyle === "en" ? "USERNAME" : "USUARIO"),
    pass: (profile: string) => join(o.envPrefix, U(profile), o.envStyle === "en" ? "PASSWORD" : "SENHA"),
  };
}
