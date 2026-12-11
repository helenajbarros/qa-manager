/**
 * Marca no print DO ERRO onde ele ocorre: caixas vermelhas em volta do que o erro cita (texto, campo, botão, seletor)
 * e uma faixa no topo com o motivo. A marcação é só um desenho por cima (nada da página é alterado) e é removida logo depois.
 * Nunca atrapalha o teste: qualquer falha aqui vira "sem marcação" e o print limpo continua valendo.
 */
import type { Page } from "playwright";

export interface MarkTarget {
  kind: "text" | "css";
  value: string;
}

const QUOTES = /[“"'`‘]([^“”"'`‘’\n]{2,80})[”"'`’]/g;
const LOCATOR_TEXT = /getBy(?:Text|Label|Placeholder|Title|AltText)\(\s*(['"`])(.+?)\1/g;
const LOCATOR_ROLE_NAME = /getByRole\([^)]*?name:\s*(['"`])(.+?)\1/g;
const LOCATOR_CSS = /\blocator\(\s*(['"`])(.+?)\1\s*\)/g;
// textos do próprio robô que não são o alvo (mensagens genéricas entre aspas)
const IGNORE = new Set(["ok", "true", "false", "null", "Expected", "Received", "undefined?"]);

/** Do texto do erro, o que dá para procurar na tela. Puro (testável). */
export function extractTargets(message: string): MarkTarget[] {
  const msg = String(message || "").slice(0, 3000);
  const out: MarkTarget[] = [];
  const seen = new Set<string>();
  const add = (kind: MarkTarget["kind"], value: string) => {
    const v = value.trim();
    if (!v || v.length > 120 || IGNORE.has(v)) return;
    const key = `${kind}:${v.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ kind, value: v });
  };
  for (const m of msg.matchAll(LOCATOR_CSS)) add("css", m[2]);
  for (const m of msg.matchAll(LOCATOR_TEXT)) add("text", m[2]);
  for (const m of msg.matchAll(LOCATOR_ROLE_NAME)) add("text", m[2]);
  for (const m of msg.matchAll(QUOTES)) add("text", m[1]);
  return out.slice(0, 6);
}

/** Primeira linha útil do erro, curta, para a faixa do topo. Puro (testável). */
export function bannerText(message: string): string {
  const lines = String(message || "")
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !/^(expected|received|locator:|call log|waiting for|=+|[-*]\s*$)/i.test(l));
  const first = lines[0] || "O teste falhou";
  return `Falhou: ${first.length > 150 ? first.slice(0, 147) + "…" : first}`;
}

/** Roda DENTRO da página (precisa ser autossuficiente: é serializada pelo Playwright). Exportada para teste. */
export function drawMarks({ targets, banner }: { targets: MarkTarget[]; banner: string }): number {
    const doc = document;
    const MARK = "data-qa-mark";
    const root = doc.body || doc.documentElement;
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const st = getComputedStyle(el as HTMLElement);
      return r.width > 4 && r.height > 4 && st.visibility !== "hidden" && st.display !== "none";
    };
    const box = (el: Element, label: string) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const d = doc.createElement("div");
      d.setAttribute(MARK, "1");
      d.style.cssText = `position:absolute;z-index:2147483646;pointer-events:none;box-sizing:border-box;border:3px solid #e11d48;border-radius:4px;background:rgba(225,29,72,0.08);left:${r.left + window.scrollX - 3}px;top:${r.top + window.scrollY - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;`;
      const tag = doc.createElement("div");
      tag.textContent = label;
      tag.style.cssText = "position:absolute;left:-3px;top:-22px;background:#e11d48;color:#fff;font:600 11px/18px sans-serif;padding:0 6px;border-radius:3px 3px 0 0;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis;";
      d.appendChild(tag);
      root.appendChild(d);
    };
    let count = 0;
    const used = new Set<Element>();
    for (const t of targets) {
      if (count >= 6) break;
      if (t.kind === "css") {
        let el: Element | null = null;
        try { el = doc.querySelector(t.value); } catch { el = null; }
        if (el && visible(el) && !used.has(el)) { used.add(el); box(el, "aqui"); count++; }
        continue;
      }
      const needle = t.value.toLowerCase();
      const all = Array.from(doc.body.querySelectorAll("*")).filter((e) => !["SCRIPT", "STYLE", "NOSCRIPT", "HTML", "BODY"].includes(e.tagName));
      const hits = all.filter((e) => {
        if (!visible(e)) return false;
        const own = ((e as HTMLElement).innerText || e.textContent || "").toLowerCase();
        const ph = ((e as HTMLInputElement).placeholder || e.getAttribute("aria-label") || "").toLowerCase();
        return own.includes(needle) || ph.includes(needle);
      });
      // o mais interno: nenhum filho também contém o texto
      const deepest = hits.filter((e) => !hits.some((o) => o !== e && e.contains(o)));
      for (const el of deepest.slice(0, 2)) {
        if (used.has(el) || count >= 6) continue;
        used.add(el);
        box(el, `“${t.value.slice(0, 40)}”`);
        count++;
      }
    }
    const bar = doc.createElement("div");
    bar.setAttribute(MARK, "1");
    bar.textContent = banner + (count ? `  ·  ${count} ponto(s) marcado(s) em vermelho` : "  ·  sem elemento para marcar (veja o motivo acima)");
    bar.style.cssText = "position:absolute;z-index:2147483647;left:0;top:0;width:100%;box-sizing:border-box;background:#be123c;color:#fff;font:600 14px/22px sans-serif;padding:6px 14px;pointer-events:none;";
    root.appendChild(bar);
    return count;
}

/** Desenha a marcação e devolve a função que remove tudo. Se nada der certo, devolve null. */
export async function markFailure(page: Page, message: string): Promise<{ marks: number; cleanup: () => Promise<void> } | null> {
  try {
    const targets = extractTargets(message);
    const banner = bannerText(message);
    const marks: number = await page.evaluate(drawMarks, { targets, banner });
    return {
      marks,
      cleanup: async () => {
        await page.evaluate(() => document.querySelectorAll("[data-qa-mark]").forEach((n) => n.remove())).catch(() => {});
      },
    };
  } catch {
    return null;
  }
}
