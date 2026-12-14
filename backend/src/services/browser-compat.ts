import type { BrowserContext } from "playwright";

/**
 * O tsx (esbuild) envolve funções nomeadas em `__name(...)`. Quando o Playwright manda uma função
 * para rodar dentro da página (page.evaluate), esse helper não existe lá e dá
 * "ReferenceError: __name is not defined". Definimos um helper neutro em todas as páginas.
 */
export async function patchContext(context: BrowserContext): Promise<BrowserContext> {
  await context.addInitScript("window.__name = window.__name || function (fn) { return fn; };");
  return context;
}
