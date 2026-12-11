import { relativePath } from "./autopilot-generator.service";

/**
 * Cobertura e risco por tela: quais telas descobertas têm teste, quais falharam e onde olhar primeiro.
 * Função pura (usa só o que o relatório do Autopilot já tem).
 */
export interface CovPage {
  url: string;
  title?: string;
  forms?: number;
  consoleErrors?: number;
  httpErrors?: number;
  apiErrors?: unknown[];
  skippedRisky?: string[];
}
export interface CovTest {
  key: string;
  status: string;
}
export interface PageCoverage {
  path: string;
  title: string;
  tests: number;
  failed: number;
  risk: number;
  level: "alto" | "médio" | "baixo";
  reasons: string[];
}
export interface Coverage {
  pagesTotal: number;
  pagesTested: number;
  percent: number;
  untested: string[];
  byPage: PageCoverage[];
}

const OWNS = (path: string, key: string) =>
  key.startsWith(`ap:smoke:${path}`) && key === `ap:smoke:${path}` ||
  key === `ap:a11y:${path}` || key === `ap:smell:${path}` || key === `ap:table:${path}` || key === `ap:perf:${path}` || key === `ap:flow:${path}` ||
  key.startsWith(`ap:form:${path}:`) || key.startsWith(`ap:click:${path}:`);

export function computeCoverage(pages: CovPage[], tests: CovTest[], baseUrl: string): Coverage {
  const byPage: PageCoverage[] = pages.map((p) => {
    const path = relativePath(p.url, baseUrl).split("?")[0] || "/";
    const own = tests.filter((t) => OWNS(path, t.key));
    const failed = own.filter((t) => t.status !== "PASSED").length;
    const api = (p.apiErrors || []).length;
    const reasons: string[] = [];
    let risk = 0;
    if (failed) { risk += failed * 5; reasons.push(`${failed} teste(s) falhando`); }
    if (api) { risk += api * 3; reasons.push(`${api} erro(s) de API`); }
    if (p.consoleErrors) { risk += p.consoleErrors * 2; reasons.push(`${p.consoleErrors} erro(s) de JavaScript`); }
    if (p.httpErrors) { risk += p.httpErrors * 2; reasons.push(`${p.httpErrors} recurso(s) com erro HTTP`); }
    if (p.forms) { risk += p.forms * 1.5; reasons.push(`${p.forms} formulário(s) (entrada de dados)`); }
    if (p.skippedRisky?.length) { risk += 1; reasons.push(`${p.skippedRisky.length} botão(ões) destrutivos não clicados`); }
    if (!own.length) { risk += 4; reasons.push("sem nenhum teste"); }
    return { path, title: p.title || path, tests: own.length, failed, risk: Math.round(risk * 10) / 10, level: risk >= 8 ? "alto" : risk >= 4 ? "médio" : "baixo", reasons };
  });
  byPage.sort((a, b) => b.risk - a.risk);
  const tested = byPage.filter((p) => p.tests > 0).length;
  return {
    pagesTotal: byPage.length,
    pagesTested: tested,
    percent: byPage.length ? Math.round((tested / byPage.length) * 100) : 0,
    untested: byPage.filter((p) => !p.tests).map((p) => p.path),
    byPage,
  };
}
