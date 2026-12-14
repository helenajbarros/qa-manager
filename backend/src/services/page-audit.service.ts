import fs from "fs";
import type { Page } from "playwright";
import { RESPONSIVE_PAGE_FN } from "./export/responsive-helpers";

/**
 * Verificações "de graça" por página, disponíveis nos scripts de teste:
 *  - auditA11y(): acessibilidade com axe-core (só problemas graves/críticos);
 *  - measurePerf(): tempos reais de carregamento da página (Navigation Timing).
 */

let axeSource: string | null = null;
function loadAxe(): string {
  if (!axeSource) axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  return axeSource;
}

export interface PerfResult {
  ttfb: number;
  domContentLoaded: number;
  load: number;
  transferKB: number;
}

/** Devolve uma linha por regra violada ("color-contrast (serious): 3 elemento(s)"). Vazio = sem problemas graves. */
export async function runA11yAudit(page: Page): Promise<string[]> {
  await page.addScriptTag({ content: loadAxe() });
  const violations = await page.evaluate(async () => {
    const axe = (window as any).axe;
    const res = await axe.run(document, { resultTypes: ["violations"] });
    return res.violations.map((v: any) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
  });
  return (violations as { id: string; impact: string; nodes: number }[])
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes} elemento(s)`);
}

export async function runPerfMeasure(page: Page): Promise<PerfResult> {
  await page.waitForLoadState("load").catch(() => {});
  return page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (!n) return { ttfb: 0, domContentLoaded: 0, load: 0, transferKB: 0 };
    return {
      ttfb: Math.round(n.responseStart),
      domContentLoaded: Math.round(n.domContentLoadedEventEnd),
      load: Math.round(n.loadEventEnd),
      transferKB: Math.round((n.transferSize || 0) / 1024),
    };
  });
}

/**
 * Responsividade: abre a tela no tamanho de celular/tablet (recarrega para o CSS e o JS responsivos valerem)
 * e devolve uma linha por problema. Vazio = sem problemas.
 *  - rolagem horizontal da página (conteúdo mais largo que a tela);
 *  - elementos visíveis que passam da borda direita (fora de áreas com rolagem própria);
 *  - alvos de toque menores que 24 px (WCAG 2.2, critério 2.5.8) — só em telas de até 768 px.
 */
export async function runResponsiveAudit(page: Page, width: number, height: number): Promise<string[]> {
  const w = Math.max(280, Math.min(1920, Math.round(width)));
  const h = Math.max(400, Math.min(2000, Math.round(height)));
  await page.setViewportSize({ width: w, height: h });
  await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
  await page.waitForLoadState("load").catch(() => {});
  await page.waitForTimeout(300);
  const label = w <= 480 ? "celular" : w <= 1024 ? "tablet" : "desktop";
  const found = (await page.evaluate(`(${RESPONSIVE_PAGE_FN})(${JSON.stringify({ w, touch: w <= 768 })})`)) as string[];
  return (found as string[]).map((l) => `${label} ${w}×${h}: ${l}`);
}
