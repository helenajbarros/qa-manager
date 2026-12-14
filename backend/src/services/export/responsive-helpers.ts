/**
 * Verificação de responsividade: a função que roda DENTRO da página (JavaScript puro) é a mesma no robô e nos
 * projetos exportados (Playwright TS, Cypress, Python) — uma única fonte, para o resultado ser igual nos dois lados.
 * Recebe { w, touch } e devolve uma lista de problemas (vazia = tudo certo).
 */
export const RESPONSIVE_PAGE_FN = `({ w, touch }) => {
  const out = [];
  const doc = document.documentElement;
  const name = (el) => {
    const t = (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 30);
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (t ? ' “' + t + '”' : '');
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  };
  const inOwnScroll = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body) {
      const o = getComputedStyle(p).overflowX;
      if ((o === 'auto' || o === 'scroll' || o === 'hidden') && p.getBoundingClientRect().right <= w + 1) return true;
      p = p.parentElement;
    }
    return false;
  };
  if (doc.scrollWidth > w + 1) out.push('rolagem horizontal: o conteúdo tem ' + doc.scrollWidth + 'px numa tela de ' + w + 'px');
  const reported = [];
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (reported.length >= 3) break;
    if (['SCRIPT', 'STYLE', 'LINK', 'META', 'BR', 'svg', 'path'].includes(el.tagName)) continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > w + 2 && r.left < w && !inOwnScroll(el) && getComputedStyle(el).position !== 'fixed') {
      if (reported.some((e) => e.contains(el))) continue;
      reported.push(el);
      out.push('elemento cortado: ' + name(el) + ' passa da borda direita (' + Math.round(r.right) + 'px em ' + w + 'px)');
    }
  }
  if (touch) {
    const small = [];
    for (const el of Array.from(document.querySelectorAll('button, [role=button], input:not([type=hidden]), select, textarea, a[href]'))) {
      if (!visible(el)) continue;
      const host = el.tagName === 'A' ? el.closest('p, li, td, span, label') : null;
      if (host && host.innerText.trim().length > el.innerText.trim().length + 10) continue; // link no meio de texto corrido
      const r = el.getBoundingClientRect();
      if (Math.min(r.width, r.height) < 24) small.push(name(el));
    }
    if (small.length) out.push('alvo de toque pequeno (menos de 24px): ' + small.slice(0, 3).join(', ') + (small.length > 3 ? ' e mais ' + (small.length - 3) : ''));
  }
  return out;
}`;

const labelOf = `const label = (w: number) => (w <= 480 ? 'celular' : w <= 1024 ? 'tablet' : 'desktop');`;

export function responsiveTs(pkg: "@playwright/test" | "playwright"): string {
  return `import type { Page } from '${pkg}';

const CHECK = ${JSON.stringify(RESPONSIVE_PAGE_FN)};

${labelOf}

/** Opens the page at the given size (reloads so responsive CSS/JS apply) and lists layout problems. Empty = OK. */
export async function checkResponsive(page: Page, width: number, height: number): Promise<string[]> {
  await page.setViewportSize({ width, height });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('load');
  await page.waitForTimeout(300);
  const found: string[] = await page.evaluate(\`(\${CHECK})(\${JSON.stringify({ w: width, touch: width <= 768 })})\`);
  return found.map((l) => \`\${label(width)} \${width}×\${height}: \${l}\`);
}
`;
}

export function responsiveCypressTs(): string {
  return `const CHECK = ${JSON.stringify(RESPONSIVE_PAGE_FN)};

${labelOf}

/** Resizes the viewport, reloads (so responsive CSS/JS apply) and yields the list of layout problems. Empty = OK. */
export function checkResponsive(width: number, height: number): Cypress.Chainable<string[]> {
  cy.viewport(width, height);
  cy.reload();
  cy.wait(300);
  return cy.window().then((win) => {
    const found = (win as unknown as { eval: (code: string) => string[] }).eval(\`(\${CHECK})(\${JSON.stringify({ w: width, touch: width <= 768 })})\`);
    return found.map((l) => \`\${label(width)} \${width}×\${height}: \${l}\`);
  });
}
`;
}

export function responsivePy(): string {
  return `import json

from playwright.sync_api import Page

CHECK = """${RESPONSIVE_PAGE_FN.replace(/\\/g, "\\\\")}"""


def _label(width: int) -> str:
    return "celular" if width <= 480 else "tablet" if width <= 1024 else "desktop"


def check_responsive(page: Page, width: int, height: int) -> list:
    """Opens the page at the given size (reloads so responsive CSS/JS apply) and lists layout problems. Empty = OK."""
    page.set_viewport_size({"width": width, "height": height})
    page.reload(wait_until="domcontentloaded")
    page.wait_for_load_state("load")
    page.wait_for_timeout(300)
    found = page.evaluate("(" + CHECK + ")(" + json.dumps({"w": width, "touch": width <= 768}) + ")")
    return [f"{_label(width)} {width}x{height}: {line}" for line in found]
`;
}
