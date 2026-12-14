/**
 * Dados criados pelo robô no sistema testado: identificar (tag), listar, editar e apagar — SÓ o que leva a tag.
 *
 * Regras de segurança (por que isso não vira "apagar tudo"):
 *  - o item precisa conter a tag no texto (padrão QA-AUTO; configurável);
 *  - a "linha" do item é o menor bloco que tem UM botão de excluir (e no máximo um de editar). Se o bloco tem
 *    vários botões de excluir, é uma lista inteira: o robô não clica;
 *  - só clica em excluir/editar de itens com a tag; nunca em itens sem ela.
 */
import type { Page, BrowserContext } from "playwright";
import { findAdvanceButton } from "./deep-crawl";
import fs from "fs";
import { markFailure } from "./failure-marker";
import path from "path";

export const DEFAULT_TAG = "QA-AUTO";
let TAG = DEFAULT_TAG;

/** Aceita letras, números, espaço, hífen, sublinhado; 2 a 24 caracteres. Fora disso volta ao padrão. */
export function sanitizeTag(raw: unknown): string {
  const t = String(raw ?? "").trim();
  return /^[\w -]{2,24}$/.test(t) ? t : DEFAULT_TAG;
}
export const setAutoTag = (raw?: unknown) => {
  TAG = sanitizeTag(raw);
};
export const getAutoTag = () => TAG;

export interface OwnItem {
  url: string;
  text: string;
  canEdit: boolean;
  canDelete: boolean;
}

export interface OwnDataReport {
  tag: string;
  found: OwnItem[];
  edited: number;
  deleted: number;
  skipped: string[];
  /** exclusões em que o SISTEMA falhou (erro HTTP/JS ao excluir, ou item que não sumiu depois de confirmado) */
  deleteFailures: DeleteFailure[];
  /** CRUD por tela: Ler (itens com a tag), Editar e Excluir */
  crud: CrudRow[];
}

export interface CrudRow {
  url: string;
  read: number;
  update: "ok" | "falhou" | "nao-testado";
  remove: "ok" | "falhou" | "nao-testado";
}

export interface DeleteFailure {
  /** operação que falhou (padrão: excluir) */
  op?: "editar" | "excluir";
  url: string;
  text: string;
  kind: "http" | "persist" | "js";
  detail: string;
  http?: { method: string; url: string; status: number }[];
  /** print da tela no momento da falha (caminho /uploads/...), quando deu para tirar */
  shot?: string;
}

/** Print da tela quando uma operação de CRUD falha. Nunca atrapalha o teste: sem print, o bug sai igual, só sem a evidência. */
async function shotOf(page: Page, hint?: string): Promise<string | undefined> {
  let cleanup: (() => Promise<void>) | undefined;
  try {
    // marca em vermelho o item onde a operação falhou (desenho por cima; removido em seguida)
    if (hint) cleanup = (await markFailure(page, hint))?.cleanup;
    const dir = path.join(__dirname, "..", "..", "uploads", "crud");
    fs.mkdirSync(dir, { recursive: true });
    const name = `crud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`;
    await page.screenshot({ path: path.join(dir, name), timeout: 5000 });
    if (cleanup) await cleanup().catch(() => {});
    return `/uploads/crud/${name}`;
  } catch {
    if (cleanup) await cleanup().catch(() => {});
    return undefined;
  }
}

const DEL = "exclu|apag|remov|delet|lixeira|🗑";
const EDIT = "edit|alterar|✏|✎";

/** Marca no DOM os itens que têm a tag e seus botões, devolvendo um resumo. */
async function markOwnItems(page: Page, tag: string): Promise<{ idx: number; text: string; canEdit: boolean; canDelete: boolean }[]> {
  return page.evaluate(
    ({ tag, del, edit }) => {
      document.querySelectorAll("[data-qa-own]").forEach((e) => {
        e.removeAttribute("data-qa-own");
        e.removeAttribute("data-qa-own-del");
        e.removeAttribute("data-qa-own-edit");
      });
      const delRe = new RegExp(del, "i");
      const editRe = new RegExp(edit, "i");
      const ctlSel = "button, a, [role=button], input[type=button], input[type=submit]";
      const label = (el: Element) => ((el as HTMLElement).innerText || (el as HTMLInputElement).value || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "");
      const visible = (el: Element) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const controls = (root: Element, re: RegExp) => Array.from(root.querySelectorAll(ctlSel)).filter((c) => visible(c) && re.test(label(c)));
      const holders: Element[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const p = n.parentElement;
        if (p && n.nodeValue && n.nodeValue.includes(tag) && !["SCRIPT", "STYLE", "TEXTAREA", "OPTION"].includes(p.tagName) && visible(p)) holders.push(p);
      }
      const out: { idx: number; text: string; canEdit: boolean; canDelete: boolean }[] = [];
      const used = new Set<Element>();
      for (const h of holders) {
        let row: Element | null = h;
        let found: Element | null = null;
        for (let depth = 0; row && depth < 9 && row !== document.body; depth++, row = row.parentElement) {
          const d = controls(row, delRe);
          const e = controls(row, editRe);
          if (d.length > 1 || e.length > 1) break; // virou lista: não é um item só
          if (d.length === 1 || e.length === 1) {
            found = row;
            break;
          }
        }
        if (!found || used.has(found)) continue;
        used.add(found);
        const idx = out.length;
        found.setAttribute("data-qa-own", String(idx));
        const d = controls(found, delRe)[0];
        const e = controls(found, editRe)[0];
        if (d) d.setAttribute("data-qa-own-del", String(idx));
        if (e) e.setAttribute("data-qa-own-edit", String(idx));
        out.push({ idx, text: ((found as HTMLElement).innerText || "").replace(/\s+/g, " ").trim().slice(0, 90), canEdit: !!e, canDelete: !!d });
      }
      return out;
    },
    { tag, del: DEL, edit: EDIT }
  );
}

/** Só lista (não mexe em nada): o que existe na tela com a tag. */
export async function listOwnItems(page: Page, tag = TAG): Promise<OwnItem[]> {
  const rows = await markOwnItems(page, tag).catch(() => []);
  return rows.map((r) => ({ url: page.url(), text: r.text, canEdit: r.canEdit, canDelete: r.canDelete }));
}

const CONFIRM = /^(sim|confirmar?|excluir|apagar|remover|deletar|delete|ok|yes)\b/i;

async function confirmDeletion(page: Page): Promise<boolean> {
  await page.waitForTimeout(500);
  const dialog = page.locator("[role=dialog], [role=alertdialog], [aria-modal=true], .modal, dialog[open]").last();
  if (!(await dialog.count().catch(() => 0))) return false;
  const buttons = dialog.locator("button, [role=button]");
  const n = await buttons.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i);
    const t = ((await b.innerText().catch(() => "")) || "").trim();
    if (CONFIRM.test(t) && !/cancel|não|nao|voltar/i.test(t)) {
      await b.click({ timeout: 3000 }).catch(() => {});
      return true;
    }
  }
  return false;
}

async function editItem(page: Page, idx: number, tag: string): Promise<boolean> {
  const btn = page.locator(`[data-qa-own-edit="${idx}"]`).first();
  if (!(await btn.count())) return false;
  await btn.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  const inputs = page.locator(`input:visible, textarea:visible`);
  const n = await inputs.count().catch(() => 0);
  let changed = false;
  for (let i = 0; i < n && !changed; i++) {
    const el = inputs.nth(i);
    const v = await el.inputValue().catch(() => "");
    if (v.startsWith(tag)) {
      await el.fill(`${v} editado`.slice(0, 80), { timeout: 2000 }).catch(() => {});
      changed = true;
    }
  }
  if (!changed) return false;
  const save = await findAdvanceButton(page).catch(() => null);
  let clicked = false;
  if (save) clicked = await page.locator(`${save.selector}:visible`).first().click({ timeout: 3000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(1000); // a tela costuma recarregar/atualizar a lista depois de salvar
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  return clicked;
}

/**
 * Passa pelas telas visitadas, lista o que tem a tag e, conforme as opções, edita e/ou apaga só isso.
 * Confirma diálogos (confirm()) apenas durante a limpeza.
 */
export async function manageOwnData(
  context: BrowserContext,
  urls: string[],
  opts: { tag?: string; edit?: boolean; remove?: boolean; maxItems?: number } = {}
): Promise<OwnDataReport> {
  const tag = opts.tag ? sanitizeTag(opts.tag) : TAG;
  const report: OwnDataReport = { tag, found: [], edited: 0, deleted: 0, skipped: [], deleteFailures: [], crud: [] };
  const budget = opts.maxItems ?? 60;
  let touched = 0;
  const page = await context.newPage();
  let nativeConfirmed = false;
  let watching = false;
  const httpBad: { method: string; url: string; status: number }[] = [];
  const jsBad: string[] = [];
  page.on("dialog", (d) => {
    if (opts.remove) nativeConfirmed = true;
    (opts.remove ? d.accept() : d.dismiss()).catch(() => {});
  });
  // só olha erros que acontecem DURANTE a exclusão (do clique até a lista atualizar)
  page.on("response", (r) => {
    if (!watching) return;
    const t = r.request().resourceType();
    const st = r.status();
    if ((t === "xhr" || t === "fetch") && st >= 400 && st !== 401 && st !== 403 && r.request().method() !== "GET") httpBad.push({ method: r.request().method(), url: r.url(), status: st });
  });
  page.on("pageerror", (e) => {
    if (watching) jsBad.push(e.message);
  });
  try {
    for (const url of [...new Set(urls)]) {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
      let rows = await markOwnItems(page, tag).catch(() => []);
      for (const r of rows) report.found.push({ url, text: r.text, canEdit: r.canEdit, canDelete: r.canDelete });
      const crud: CrudRow = { url, read: rows.length, update: "nao-testado", remove: "nao-testado" };
      if (rows.length) report.crud.push(crud);
      if (!opts.edit && !opts.remove) continue;
      // reanalisa a tela depois de cada ação (a lista muda); cada item é tratado uma única vez
      const keyOf = (t: string) => t.replace(/( editado)+/g, "").slice(0, 40);
      const seen = new Set<string>();
      for (let guard = 0; guard < 25 && touched < budget; guard++) {
        rows = await markOwnItems(page, tag).catch(() => []);
        const row = rows.find((r) => !seen.has(keyOf(r.text)));
        if (!row) break;
        seen.add(keyOf(row.text));
        touched++;
        if (opts.edit && row.canEdit) {
          httpBad.length = 0;
          jsBad.length = 0;
          watching = true;
          const saved = await editItem(page, row.idx, tag);
          watching = false;
          rows = await markOwnItems(page, tag).catch(() => []);
          if (saved) {
            const reflected = rows.some((r) => / editado/.test(r.text));
            if (httpBad.length) {
              crud.update = "falhou";
              report.deleteFailures.push({ op: "editar", url, text: row.text, kind: "http", detail: `Ao salvar a edição o sistema respondeu com erro: ${httpBad.slice(0, 3).map((h) => `${h.method} ${new URL(h.url).pathname} → HTTP ${h.status}`).join("; ")}`, http: httpBad.slice(0, 5), shot: await shotOf(page, `Operação falhou no item “${String(row.text).slice(0, 60)}”`) });
            } else if (jsBad.length) {
              crud.update = "falhou";
              report.deleteFailures.push({ op: "editar", url, text: row.text, kind: "js", detail: `Erro de JavaScript ao salvar a edição: ${jsBad[0].slice(0, 200)}`, shot: await shotOf(page, `Operação falhou no item “${String(row.text).slice(0, 60)}”`) });
            } else if (!reflected && rows.length) {
              crud.update = "falhou";
              report.deleteFailures.push({ op: "editar", url, text: row.text, kind: "persist", detail: "A edição foi salva, sem mensagem de erro, mas a lista continua mostrando o valor antigo.", shot: await shotOf(page, `Operação falhou no item “${String(row.text).slice(0, 60)}”`) });
            } else crud.update = "ok";
            report.edited++;
          }
        }
        if (!opts.remove) continue;
        const target = rows.find((r) => keyOf(r.text) === keyOf(row.text));
        if (!target || !target.canDelete) {
          report.skipped.push(row.text);
          continue;
        }
        httpBad.length = 0;
        jsBad.length = 0;
        nativeConfirmed = false;
        watching = true;
        await page.locator(`[data-qa-own-del="${target.idx}"]`).first().click({ timeout: 3000 }).catch(() => {});
        const confirmedByModal = await confirmDeletion(page);
        await page.waitForTimeout(800);
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
        watching = false;
        const after = await markOwnItems(page, tag).catch(() => []);
        const stillThere = after.some((r) => keyOf(r.text) === keyOf(row.text));
        if (stillThere) report.skipped.push(row.text);
        else report.deleted++;
        if (crud.remove !== "falhou") crud.remove = stillThere ? (confirmedByModal || nativeConfirmed ? "falhou" : "nao-testado") : "ok";
        // o sistema falhou? (limitação do robô, como "não achei o botão de confirmar", NÃO vira bug)
        if (httpBad.length) {
          report.deleteFailures.push({ url, text: row.text, kind: "http", detail: `A exclusão respondeu com erro: ${httpBad.slice(0, 3).map((h) => `${h.method} ${new URL(h.url).pathname} → HTTP ${h.status}`).join("; ")}`, http: httpBad.slice(0, 5), shot: await shotOf(page, `Operação falhou no item “${String(row.text).slice(0, 60)}”`) });
        } else if (jsBad.length) {
          report.deleteFailures.push({ url, text: row.text, kind: "js", detail: `Erro de JavaScript ao excluir: ${jsBad[0].slice(0, 200)}`, shot: await shotOf(page, `Operação falhou no item “${String(row.text).slice(0, 60)}”`) });
        } else if (stillThere && (confirmedByModal || nativeConfirmed)) {
          report.deleteFailures.push({ url, text: row.text, kind: "persist", detail: "A exclusão foi confirmada, sem mensagem de erro, mas o item continua na lista.", shot: await shotOf(page, `Operação falhou no item “${String(row.text).slice(0, 60)}”`) });
        }
      }
    }
  } finally {
    await page.close().catch(() => {});
  }
  return report;
}
