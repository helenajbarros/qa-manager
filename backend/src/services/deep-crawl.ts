import type { Page } from "playwright";
import type { FieldSpec } from "./exploratory.service";
import type { FieldRule, FieldType } from "./test-data.service";

// carregado só quando preciso: test-data.service puxa o banco, e o rastreador/executor não podem depender dele ao importar
// eslint-disable-next-line @typescript-eslint/no-var-requires
const td = () => require("./test-data.service") as typeof import("./test-data.service");

/**
 * Regressão completa: além de seguir links, o rastreador clica em menus, abas e botões
 * "seguros" para descobrir rotas de SPA e provocar as chamadas de API de cada tela.
 * Nada que apague, envie, pague ou saia do sistema é clicado.
 */

export interface ApiCallError {
  method: string;
  url: string;
  status: number;
}

export interface Interaction {
  label: string;
  selector: string;
  /** "nav": levou a outra rota; "click": mexeu na mesma tela (aba, modal, filtro…) */
  kind: "nav" | "click";
  /** item de menu/abas (clicar no item da própria tela não é um teste útil) */
  inMenu?: boolean;
  /** janela (modal/drawer) que abriu depois do clique: título e campos */
  modal?: { title: string; fields: string[] };
  /** item de submenu: antes de clicar nele é preciso clicar neste item pai */
  via?: { label: string; selector: string };
  urlAfter?: string;
  apiErrors: ApiCallError[];
  consoleErrors: string[];
}

export interface ClickCandidate {
  label: string;
  selector: string;
  inMenu: boolean;
}

/** Palavras que indicam ação que altera/apaga dados, paga, envia ou encerra a sessão. */
const RISKY =
  /(exclu|apag|remov|delet|destro|elimin|limp|zerar|reset|restaur|sair|logout|log ?out|sign ?out|encerrar|\b(?:desativ|inativ)(?:ar|e|ação|acao)\b|bloquear|desbloquear|cancel|pagar|pagamento|comprar|finaliz|confirm|enviar|submit|salvar|save|publicar|aprovar|reprovar|importar|transferir|assinar|checkout|emitir|gerar boleto|aceitar|rejeitar|arquivar|inscrev|\bdelete\b|\bremove\b)/i;

/** "Limpar filtros/busca" só mexe na tela, não nos dados. */
const SAFE_CLEAR = /^limpar (os |o |a |as )?(filtros?|busca|pesquisa|campos?)$/i;

export function isRiskyLabel(label: string): boolean {
  if (SAFE_CLEAR.test(label.trim())) return false;
  return RISKY.test(label);
}

/** Erro de API que importa: xhr/fetch com status >= 400, exceto 401/403 (sessão/permissão esperadas). */
export function isApiFailure(status: number, resourceType: string): boolean {
  return status >= 500 || (status >= 400 && status !== 401 && status !== 403 && (resourceType === "xhr" || resourceType === "fetch"));
}

/** Lista os elementos clicáveis seguros da página (menu primeiro). */
export async function findClickCandidates(page: Page, max: number): Promise<{ safe: ClickCandidate[]; risky: string[] }> {
  const raw = await page.evaluate(() => {
    const out: { label: string; selector: string; inMenu: boolean; tag: string }[] = [];
    const seen = new Set<string>();
    const esc = (s: string) => JSON.stringify(s);
    let rowActionTaken = false;
    let burgerTaken = false;
    const cssPath = (el: Element) => {
      const parts: string[] = [];
      let cur: Element | null = el;
      while (cur && cur.tagName !== "BODY" && parts.length < 8) {
        const parent: Element | null = cur.parentElement;
        const idx = parent ? Array.from(parent.children).indexOf(cur) + 1 : 1;
        parts.unshift(`${cur.tagName.toLowerCase()}:nth-child(${idx})`);
        cur = parent;
      }
      return "body > " + parts.join(" > ");
    };
    const els = Array.from(document.querySelectorAll('a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="link"], summary, [onclick], nav li, aside li')) as HTMLElement[];
    for (const el of els) {
      const anyEl = el as any;
      if (anyEl.disabled || el.getAttribute("aria-disabled") === "true") continue;
      // <button> sem type vale "submit" só dentro de um <form>; fora dele é botão comum
      const typeAttr = (el.getAttribute("type") || "").toLowerCase();
      if (typeAttr === "submit" || typeAttr === "reset" || (el.tagName === "BUTTON" && !typeAttr && el.closest("form"))) continue;
      if (el.tagName === "A") {
        const href = el.getAttribute("href") || "";
        // links normais já são seguidos pelo rastreador; aqui só os que não são (âncora vazia, javascript:)
        if (!(href === "" || href === "#" || href.startsWith("javascript:"))) continue;
        if (el.getAttribute("target") === "_blank") continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || style.pointerEvents === "none") continue;
      const text = (el.innerText || "").trim().replace(/\s+/g, " ");
      let label = (el.getAttribute("aria-label") || text || el.getAttribute("title") || "").trim();
      // botão só com ícone (⋮) na primeira linha de uma tabela: é o menu de ações do item (Ver detalhes, Inscrever-se…)
      let rowActionSel = "";
      if (!label && !rowActionTaken && (el.tagName === "BUTTON" || el.getAttribute("role") === "button") && el.querySelector("svg, img, i, span") && el.closest("tr, [role=row]") && !el.closest("thead")) {
        label = "Ações da linha";
        rowActionTaken = true;
        const row = el.closest("tr, [role=row]") as HTMLElement;
        const btns = Array.from(row.querySelectorAll("button, [role=button]"));
        rowActionSel = `${row.tagName === "TR" ? "tbody tr" : "[role=row]"} >> nth=0 >> ${el.tagName === "BUTTON" ? "button" : "[role=button]"} >> nth=${btns.indexOf(el)}`;
      }
      // ícone de menu recolhido (hambúrguer) no canto superior esquerdo: abre o menu lateral
      if (!label && !burgerTaken && rect.left < 220 && rect.top < 150 && !el.closest("tr, form") && (/burger|hamburg|menu|toggle|sidebar|drawer/i.test(String(el.className || "") + " " + (el.id || "")) || ((el.tagName === "BUTTON" || el.getAttribute("role") === "button") && !!el.querySelector("svg, img, i")))) {
        label = "Menu (hambúrguer)";
        burgerTaken = true;
        rowActionSel = cssPath(el);
      }
      if (!label || label.length > 60) continue;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute("role");
      const stable = ["data-testid", "data-test", "data-cy", "data-qa"].map((a) => (el.getAttribute(a) ? `[${a}=${esc(el.getAttribute(a)!)}]` : "")).find(Boolean);
      const base = tag === "li" ? "li" : role ? `${tag}[role="${role}"]` : tag;
      const selector = rowActionSel || stable || (el.id && !/^\d|[:.]|\d{4,}/.test(el.id) ? `[id=${esc(el.id)}]` : `${base}:has-text(${esc(label)})`);
      const key = selector + "|" + label;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ label, selector, inMenu: !!el.closest("nav, aside, header, [role=navigation], [role=menubar]"), tag });
    }
    return out;
  });
  const safe: ClickCandidate[] = [];
  const risky: string[] = [];
  for (const c of raw) {
    if (isRiskyLabel(c.label)) risky.push(c.label);
    else safe.push({ label: c.label, selector: c.selector, inMenu: c.inMenu });
  }
  safe.sort((a, b) => Number(b.inMenu) - Number(a.inMenu));
  return { safe: safe.slice(0, max), risky: [...new Set(risky)].slice(0, 20) };
}

// ---------------------------------------------------------------------------------------------
// Preencher e avançar: preenche os campos da tela e clica em Avançar/Próximo/Continuar/Salvar/Enviar,
// repetindo até acabar as etapas (assistentes de várias telas). Nunca clica em excluir/pagar/sair.
// ---------------------------------------------------------------------------------------------


export interface FlowStep {
  fields: FieldSpec[];
  advance: { label: string; selector: string };
  urlAfter?: string;
  apiErrors: ApiCallError[];
  consoleErrors: string[];
}

/** Rótulos que avançam/gravam. Os de cima têm prioridade (assistente antes de gravar). */
const ADVANCE_FIRST = /^(avan[cç]ar|pr[óo]xim[oa]|continuar|seguinte|next|continue|prosseguir|verificar|consultar|validar)\b/i;
const ADVANCE_SAVE = /^(salvar|gravar|save|enviar|send|submit|cadastrar|criar|adicionar|concluir|registrar)\b/i;
/** O que nunca é clicado, mesmo nesse modo. */
const NEVER = /(exclu|apag|remov|delet|destro|elimin|sair|logout|log ?out|sign ?out|encerrar|pagar|pagamento|comprar|checkout|cancel|desativ|inativar|bloquear|transferir|aprovar|reprovar)/i;

export function advanceRank(label: string): number {
  const l = label.trim();
  if (NEVER.test(l)) return 0;
  if (ADVANCE_FIRST.test(l)) return 2;
  if (ADVANCE_SAVE.test(l)) return 1;
  return 0;
}

/** Campos visíveis, habilitados e vazios da tela inteira (dentro ou fora de <form>). */
export async function describeLooseFields(page: Page): Promise<FieldSpec[]> {
  return page.evaluate(() => {
    const esc = (v: string) => JSON.stringify(v);
    const best = (el: any): string => {
      for (const a of ["data-testid", "data-test", "data-cy", "data-qa"]) {
        const v = el.getAttribute(a);
        if (v) return `[${a}=${esc(v)}]`;
      }
      if (el.id && !/^\d|[:.]|\d{4,}/.test(el.id)) return `[id=${esc(el.id)}]`;
      if (el.name) return `${el.tagName.toLowerCase()}[name=${esc(el.name)}]`;
      const aria = el.getAttribute("aria-label");
      if (aria) return `[aria-label=${esc(aria)}]`;
      if (el.placeholder) return `[placeholder=${esc(el.placeholder)}]`;
      return "";
    };
    const labelOf = (el: any): string => {
      if (el.id) {
        const l = document.querySelector(`label[for=${esc(el.id)}]`) as HTMLElement | null;
        if (l) return (l.innerText || "").trim();
      }
      const p = el.closest("label") as HTMLElement | null;
      return p ? (p.innerText || "").trim() : "";
    };
    const out: any[] = [];
    document.querySelectorAll("input, textarea, select").forEach((el: any) => {
      const type = (el.type || "").toLowerCase();
      if (["submit", "button", "hidden", "image", "reset", "file", "range", "color"].includes(type)) return;
      if (el.disabled || el.readOnly) return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || getComputedStyle(el).visibility === "hidden") return;
      if ((type === "checkbox" || type === "radio") ? el.checked : el.tagName !== "SELECT" && el.value) return;
      const selector = best(el);
      if (!selector) return;
      let firstOption: string | undefined;
      if (el.tagName === "SELECT") {
        const opt = Array.from(el.options as HTMLOptionElement[]).find((o) => o.value && !o.disabled);
        firstOption = opt ? opt.value : undefined;
        if (el.value) return; // já tem opção escolhida
      }
      out.push({
        selector,
        tag: el.tagName.toLowerCase(),
        type,
        name: el.name || "",
        id: el.id || "",
        label: labelOf(el),
        placeholder: el.placeholder || "",
        ariaLabel: el.getAttribute("aria-label") || "",
        required: !!el.required,
        minLength: el.minLength > 0 ? el.minLength : undefined,
        maxLength: el.maxLength > 0 && el.maxLength < 100000 ? el.maxLength : undefined,
        pattern: el.pattern || undefined,
        firstOption,
        visible: true,
      });
    });
    return out;
  });
}

/** Botão de avançar/gravar visível e habilitado (o de maior prioridade). */
export async function findAdvanceButton(page: Page): Promise<{ label: string; selector: string } | null> {
  const cands = await page.evaluate(() => {
    const esc = (v: string) => JSON.stringify(v);
    const out: { label: string; selector: string }[] = [];
    document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"], a[role="button"]').forEach((el: any) => {
      if (el.disabled || el.getAttribute("aria-disabled") === "true") return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || getComputedStyle(el).visibility === "hidden") return;
      const label = String(el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
      if (!label || label.length > 40) return;
      let selector = "";
      for (const a of ["data-testid", "data-test", "data-cy", "data-qa"]) if (!selector && el.getAttribute(a)) selector = `[${a}=${esc(el.getAttribute(a))}]`;
      if (!selector && el.id && !/^\d|[:.]|\d{4,}/.test(el.id)) selector = `[id=${esc(el.id)}]`;
      if (!selector) selector = el.tagName === "INPUT" ? `input[type=${esc(el.type)}][value=${esc(el.value)}]` : `${el.tagName.toLowerCase()}:has-text(${esc(label)})`;
      out.push({ label, selector });
    });
    return out;
  });
  const ranked = cands.map((c) => ({ ...c, rank: advanceRank(c.label) })).filter((c) => c.rank > 0);
  ranked.sort((a, b) => b.rank - a.rank); // sort estável: mantém a ordem da tela entre iguais
  return ranked[0] ? { label: ranked[0].label, selector: ranked[0].selector } : null;
}

/** Prefixo dos textos criados pelo robô, para você achar e limpar depois. */
export const AUTO_PREFIX = "QA-AUTO";
// a tag usada é a configurada na rodada (own-data.ts); carregada sob demanda para não criar dependência circular
// eslint-disable-next-line @typescript-eslint/no-var-requires
const currentTag = (): string => (require("./own-data") as typeof import("./own-data")).getAutoTag();
// só leva a tag o que é texto livre: documentos, e-mail, senha, telefone, datas, números, links e códigos têm formato próprio
const RIGID: FieldType[] = ["cpf", "cnpj", "email", "phone", "cep", "date", "password", "number", "url", "username", "state", "rg", "cnh", "titulo", "pis", "cartao", "placa", "renavam"];

/** Valor de um campo no modo "preencher e avançar": o da massa de dados / gerado, com prefixo QA-AUTO nos textos livres. */
export function autoValue(rules: Map<string, FieldRule>, f: FieldSpec): { value: string; type: FieldType } {
  const { fieldKey, inferFieldType, valueForField } = td();
  const hint = [f.name, f.id, f.ariaLabel, f.label, f.placeholder].join(" ");
  const key = fieldKey(f);
  const type = inferFieldType(hint, f.type);
  let value = valueForField(rules, key, type, f.type);
  const hasRule = rules.get(key)?.valid?.length;
  if (!hasRule && !value.includes("{{") && !RIGID.includes(type) && !f.pattern && !["number", "date", "tel", "url", "email"].includes(f.type)) {
    value = `${currentTag()} ${value}`;
    if (f.maxLength && value.length > f.maxLength) value = value.slice(0, f.maxLength);
  }
  return { value, type };
}

/** Preenche um campo no navegador (usa valores reais: tokens dinâmicos já resolvidos). */
export async function fillFieldNow(page: Page, f: FieldSpec, rules: Map<string, FieldRule>, override?: string): Promise<void> {
  const loc = page.locator(f.selector).first();
  try {
    if (f.tag === "select") {
      if (f.firstOption) await loc.selectOption(f.firstOption, { timeout: 3000 });
    } else if (f.type === "checkbox" || f.type === "radio") {
      await loc.check({ timeout: 3000 });
    } else {
      const { fieldKey, valueForField, substituteVariables } = td();
      let real = f.type === "password" ? valueForField(rules, fieldKey(f) || "senha", "password") : autoValue(rules, f).value;
      // valor sugerido pela IA (só texto livre; a tag do robô entra do mesmo jeito)
      if (override && f.type !== "password" && !["email", "tel", "number", "date", "url"].includes(f.type) && !f.pattern) {
        const hint = [f.name, f.id, f.ariaLabel, f.label, f.placeholder].join(" ");
        real = td().withQaTag(hint, override);
        if (f.maxLength && real.length > f.maxLength) real = real.slice(0, f.maxLength);
      }
      await loc.fill(substituteVariables(real, []), { timeout: 3000 });
    }
  } catch {
    /* campo coberto ou sumiu: segue com os outros */
  }
}
