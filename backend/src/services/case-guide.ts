/**
 * Guia pelos casos de teste: lê os passos escritos por pessoas ("Acessar o menu Startups", "Clicar em Editais",
 * "Abrir /usuarios") e extrai as telas que o robô deve visitar, mesmo quando ele não consegue descobrir o menu sozinho.
 */
import { isRiskyLabel } from "./deep-crawl";

export interface NavHints {
  labels: string[];
  urls: string[];
}

const STOP = new Set(["login", "entrar", "sair", "sistema", "aplicação", "aplicacao", "navegador", "botão", "botao", "campo", "tela", "página", "pagina", "menu", "hamburguer", "hambúrguer", "aba", "sucesso", "erro", "usuário e senha", "e-mail", "email", "senha"]);
const CAP = "[A-ZÀ-Ú][\\wÀ-ú.-]*(?:\\s[A-ZÀ-Ú][\\wÀ-ú.-]*){0,2}";
const VERB = "(?:acessar|acesse|abrir|abra|ir para|vá para|va para|navegar para|navegue para|entrar em|entrar na|entrar no|clicar em|clicar no|clicar na|clique em|clique no|clique na|selecionar|selecione)";
const RE_QUOTED = new RegExp(`(?:${VERB}|menu|aba|tela|página|pagina|módulo|modulo|opção|opcao|item|link)\\s+(?:o |a |os |as |de |do |da |no |na )*["“'‘]([^"”'’]{2,30})["”'’]`, "gi");
const RE_VERB_CAP = new RegExp(`${VERB}\\s+(?:o |a |os |as )?(?:menu |tela |aba |página |pagina |módulo |modulo |opção |opcao |link )?(?:de |do |da )?(${CAP})`, "g");
const RE_NOUN_CAP = new RegExp(`(?:menu|aba|tela|página|pagina|módulo|modulo|seção|secao)\\s+(?:de |do |da )?(${CAP})`, "g");
const RE_URL = /https?:\/\/[^\s"'<>)]+/gi;
const RE_PATH = /(?:acessar|acesse|abrir|abra|ir para|navegar para|url|rota)\s*:?\s*["“']?(\/[a-z0-9][a-z0-9\-_/]*)/gi;

function clean(l: string): string {
  return l.replace(/[.,;:!?]+$/, "").replace(/\s+/g, " ").trim();
}

function acceptable(label: string): boolean {
  const l = label.toLowerCase();
  if (l.length < 3 || l.length > 30) return false;
  if (STOP.has(l)) return false;
  if (isRiskyLabel(label)) return false;
  return true;
}

/** Extrai nomes de telas/menus e endereços dos textos dos casos. */
export function extractNavHints(texts: string[], max = 30): NavHints {
  const labels = new Map<string, string>();
  const urls = new Set<string>();
  for (const raw of texts) {
    const t = String(raw || "").replace(/_x000d_/gi, " ").replace(/[\r\n]+/g, " ").replace(/\b(Acessar|Acesse|Abrir|Abra|Clicar|Clique|Selecionar|Selecione|Navegar|Navegue|Entrar|Ir|Vá|Va)\b/g, (m) => m.toLowerCase());
    if (!t.trim()) continue;
    for (const re of [RE_QUOTED, RE_VERB_CAP, RE_NOUN_CAP]) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(t))) {
        const l = clean(m[1]);
        if (acceptable(l) && !labels.has(l.toLowerCase())) labels.set(l.toLowerCase(), l);
      }
    }
    for (const m of t.matchAll(RE_URL)) urls.add(m[0].replace(/[.,;]+$/, ""));
    for (const m of t.matchAll(RE_PATH)) urls.add(m[1]);
  }
  return { labels: [...labels.values()].slice(0, max), urls: [...urls].slice(0, max) };
}

export interface GuidedResult {
  label: string;
  url?: string; // para onde o clique levou
  found: boolean;
}
