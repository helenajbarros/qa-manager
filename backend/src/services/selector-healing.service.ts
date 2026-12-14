import type { Page } from "playwright";

/**
 * "Cura" de seletores — em modo SUGESTÃO: quando um teste falha porque um
 * elemento não foi encontrado, procura na tela atual o elemento mais parecido
 * e sugere um seletor melhor. Nada é alterado sozinho: quem decide é a pessoa
 * (um seletor "curado" errado esconderia um bug de verdade).
 */

export interface Candidate {
  tag: string;
  id: string;
  name: string;
  testid: string;
  aria: string;
  placeholder: string;
  text: string;
  role: string;
  type: string;
}

export interface Suggestion {
  selector: string;
  score: number;
  description: string;
}

const tokens = (s: string): string[] =>
  s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);

/** Palavras que o seletor quebrado "queria" achar (valores de atributos, texto, papel). */
export function hintFromSelector(selector: string): { words: string[]; tag?: string; role?: string } {
  const words: string[] = [];
  let tag: string | undefined;
  let role: string | undefined;
  const r = selector.match(/^role=(\w+)/);
  if (r) role = r[1];
  const t = selector.match(/^text="(.*)"$/);
  if (t) words.push(...tokens(t[1]));
  for (const m of selector.matchAll(/\[[\w-]+(?:[~|^$*]?=)["']?([^"'\]]+)["']?\]/g)) words.push(...tokens(m[1]));
  for (const m of selector.matchAll(/[#.]([\w-]+)/g)) words.push(...tokens(m[1]));
  const tg = selector.match(/^([a-z][a-z0-9]*)(?=[#.\[:]|$)/);
  if (tg && !selector.startsWith("role=") && !selector.startsWith("text=")) tag = tg[1];
  return { words: [...new Set(words)], tag, role };
}

function candidateTokens(c: Candidate): Set<string> {
  return new Set([c.id, c.name, c.testid, c.aria, c.placeholder, c.text].flatMap((v) => tokens(v || "")));
}

export function bestSelector(c: Candidate): string {
  if (c.testid) return `[data-testid="${c.testid}"]`;
  if (c.id && /^[A-Za-z][\w-]*$/.test(c.id)) return `#${c.id}`;
  if (c.name) return `${c.tag}[name="${c.name}"]`;
  const label = (c.aria || c.text || c.placeholder || "").trim().slice(0, 60);
  if (c.role && label) return `role=${c.role}[name="${label.replace(/"/g, "'")}"]`;
  if (label) return `text="${label.replace(/"/g, "'")}"`;
  return c.tag;
}

export function rank(failed: string, candidates: Candidate[], max = 3): Suggestion[] {
  const hint = hintFromSelector(failed);
  if (hint.words.length === 0 && !hint.role) return [];
  const out: Suggestion[] = [];
  for (const c of candidates) {
    const set = candidateTokens(c);
    const hits = hint.words.filter((w) => set.has(w) || [...set].some((s) => s.length > 3 && (s.includes(w) || w.includes(s)) && Math.min(s.length, w.length) > 3)).length;
    let score = hint.words.length ? hits / hint.words.length : 0;
    if (hint.tag && hint.tag === c.tag) score += 0.15;
    if (hint.role && (hint.role === c.role || (hint.role === "button" && c.tag === "button") || (hint.role === "link" && c.tag === "a"))) score += 0.2;
    if (score < 0.5) continue;
    const selector = bestSelector(c);
    const strip = (x: string) => x.replace(/^[a-z][a-z0-9]*(?=[#.\[])/, "");
    if (strip(selector) === strip(failed)) continue;
    const label = c.text || c.aria || c.placeholder || c.name || c.id;
    out.push({ selector, score: Math.min(1, score), description: `${c.tag}${label ? ` "${label.trim().slice(0, 40)}"` : ""}` });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

/** Extrai o seletor que não foi encontrado da mensagem de erro do Playwright. */
export function failedSelectorFrom(message: string): string | null {
  const m = message.match(/waiting for (?:locator\()?(['"`])([\s\S]+?)\1\)?(?:\.first\(\))?\s*(?:\n|$)/);
  if (m) return m[2].replace(/\\(['"])/g, "$1");
  const m2 = message.match(/waiting for selector (['"`])([\s\S]+?)\1/);
  return m2 ? m2[2] : null;
}

export async function suggestForFailure(page: Page, errorMessage: string): Promise<string | null> {
  if (!/Timeout|waiting for|not found|strict mode/i.test(errorMessage)) return null;
  const failed = failedSelectorFrom(errorMessage);
  if (!failed) return null;
  try {
    const candidates = await Promise.race([
      page.evaluate(() => {
        const els = Array.from(document.querySelectorAll("a,button,input,select,textarea,label,summary,[role],[data-testid]")).slice(0, 400);
        return els
          .filter((e) => (e as HTMLElement).offsetParent !== null || e.tagName === "INPUT")
          .map((e) => ({
            tag: e.tagName.toLowerCase(),
            id: e.id || "",
            name: e.getAttribute("name") || "",
            testid: e.getAttribute("data-testid") || e.getAttribute("data-test") || e.getAttribute("data-cy") || "",
            aria: e.getAttribute("aria-label") || "",
            placeholder: e.getAttribute("placeholder") || "",
            text: ((e as HTMLElement).innerText || (e as HTMLInputElement).value || "").trim().slice(0, 80),
            role: e.getAttribute("role") || "",
            type: e.getAttribute("type") || "",
          }));
      }) as Promise<Candidate[]>,
      new Promise<Candidate[]>((_r, rej) => setTimeout(() => rej(new Error("timeout")), 5000)),
    ]);
    const found = rank(failed, candidates);
    if (found.length === 0) return null;
    return `💡 Seletor não encontrado: ${failed}. Elementos parecidos na tela: ${found.map((s) => `${s.selector} (${s.description})`).join("; ")}. Se a tela mudou de propósito, atualize o teste com um deles.`;
  } catch {
    return null;
  }
}
