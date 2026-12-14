/**
 * Envia os casos de teste do projeto para a tela de cenários/testes do PRÓPRIO sistema testado (ex.: PTHI),
 * como uma pessoa faria: entra com o perfil de acesso (Massa de dados), abre a tela de cenários, clica em
 * criar, preenche título/descrição/passos/resultado esperado/prioridade/módulo pelos RÓTULOS dos campos e salva.
 *
 * Segurança: só em homologação/teste; todo cenário leva a tag (padrão QA-AUTO) no título; não duplica
 * (confere a lista antes e guarda o que já enviou); "ensaio" preenche UM cenário e NÃO salva.
 */
import { chromium } from "playwright";
import type { Page } from "playwright";
import { prisma } from "../config/db";
import { getProjectAuth, authForProfile, profileFromText } from "./test-data.service";
import { loadEnvKind, writesAllowed } from "./environment";
import { performLogin } from "./exploratory.service";
import { getAutoTag } from "./own-data";

const KIND = "scope";
const CFG = "pthi-send";
const SENT = "pthi-sent";

export interface PthiConfig {
  screenUrl: string;
  includeAuto: boolean;
  /** "" = login padrão do projeto; "__caso__" = o perfil citado em cada caso ("logado como Gestor"); ou o nome de um perfil */
  profile: string;
}

export async function loadPthiConfig(projectId: string): Promise<PthiConfig> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: KIND, name: CFG } } }).catch(() => null);
  const d = (row?.data as any) || {};
  return { screenUrl: String(d.screenUrl || ""), includeAuto: d.includeAuto === true, profile: String(d.profile || "") };
}

export async function savePthiConfig(projectId: string, cfg: Partial<PthiConfig>): Promise<PthiConfig> {
  const cur = await loadPthiConfig(projectId);
  const next: PthiConfig = { screenUrl: cfg.screenUrl !== undefined ? normalizeScreenUrl(cfg.screenUrl) : cur.screenUrl, includeAuto: cfg.includeAuto !== undefined ? !!cfg.includeAuto : cur.includeAuto, profile: cfg.profile !== undefined ? String(cfg.profile).slice(0, 60) : cur.profile };
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: KIND, name: CFG } },
    create: { projectId, kind: KIND, name: CFG, data: next as any, source: "manual" },
    update: { data: next as any },
  });
  return next;
}

export function normalizeScreenUrl(raw: string): string {
  const t = String(raw || "").trim();
  if (!t) return "";
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    throw new Error("Endereço da tela de cenários inválido. Cole o endereço completo, ex.: https://pthi-homolog.empresa.com/cenarios");
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error("Use um endereço http(s) sem usuário e senha.");
  return u.toString();
}

async function loadSent(projectId: string): Promise<Record<string, string>> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: KIND, name: SENT } } }).catch(() => null);
  return ((row?.data as any)?.map as Record<string, string>) || {};
}
async function saveSent(projectId: string, map: Record<string, string>) {
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: KIND, name: SENT } },
    create: { projectId, kind: KIND, name: SENT, data: { map } as any, source: "manual" },
    update: { data: { map } as any },
  });
}

export interface PthiItem {
  title: string;
  status: "enviado" | "ja-existia" | "ensaio" | "falhou";
  detail: string;
  filled?: string[];
}
export interface PthiResult {
  dryRun: boolean;
  screenUrl: string;
  total: number;
  sent: number;
  existing: number;
  failed: number;
  items: PthiItem[];
}

const stepsText = (steps: unknown): string =>
  (Array.isArray(steps) ? (steps as { action?: string; expected?: string }[]) : [])
    .map((s, i) => `${i + 1}. ${s.action || ""}${s.expected ? ` → esperado: ${s.expected}` : ""}`)
    .join("\n");
const expectedText = (steps: unknown): string =>
  (Array.isArray(steps) ? (steps as { expected?: string }[]) : []).map((s) => s.expected).filter(Boolean).join("; ");

const PRIORITY_WORDS: Record<string, string[]> = { LOW: ["baixa", "low"], MEDIUM: ["media", "média", "medium", "normal"], HIGH: ["alta", "high"], CRITICAL: ["critica", "crítica", "urgente", "critical"] };

/** Classificador como TEXTO: roda igual no Node e dentro da página (sem depender do compilador). */
const CLASSIFY_SRC = `function (hint) {
  var h = String(hint).normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase();
  if (/resultado esperado|esperado|expected/.test(h)) return "expected";
  if (/passo|procedimento|roteiro|steps/.test(h)) return "steps";
  if (/prioridade|priority/.test(h)) return "priority";
  if (/modulo|module|funcionalidade/.test(h)) return "module";
  if (/descri|objetivo|resumo|detalhe|description/.test(h)) return "description";
  if (/titulo|nome|cenario|caso|title|name/.test(h)) return "title";
  return "other";
}`;
// eslint-disable-next-line no-new-func
const classifyImpl = new Function(`return (${CLASSIFY_SRC})`)() as (h: string) => string;

/** Classifica um campo pelo rótulo/placeholder/name/id. */
export function classifyField(hint: string): "title" | "description" | "steps" | "expected" | "priority" | "module" | "other" {
  return classifyImpl(hint) as any;
}

async function openCreate(page: Page): Promise<boolean> {
  const re = /^\s*(\+\s*)?(novo|nova|criar|adicionar|cadastrar|incluir)\b/i;
  const btn = page.locator("button, a, [role=button]").filter({ hasText: re }).first();
  if (!(await btn.count().catch(() => 0))) return false;
  await btn.click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(700);
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  return true;
}

/** Preenche o formulário aberto (janela ou página) pelos rótulos. Devolve o que preencheu e o que ficou obrigatório e vazio. */
async function fillForm(page: Page, v: { title: string; description: string; steps: string; expected: string; priority: string[]; module: string }): Promise<{ filled: string[]; missing: string[] }> {
  return page.evaluate(
    ({ v, classifySrc }) => {
      // eslint-disable-next-line no-new-func
      const classify = new Function(`return (${classifySrc})`)() as (h: string) => string;
      const dialog = Array.from(document.querySelectorAll("[role=dialog], [aria-modal=true], .modal, dialog[open]")).filter((e) => (e as HTMLElement).getBoundingClientRect().width > 0).pop();
      const root: Element = dialog || document.body;
      const visible = (el: Element) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const labelOf = (el: Element): string => {
        const id = el.getAttribute("id");
        const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent || "" : "";
        const wrap = el.closest("label")?.textContent || "";
        const prev = el.previousElementSibling?.textContent || el.parentElement?.previousElementSibling?.textContent || "";
        return [byFor, wrap, el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), id, prev].filter(Boolean).join(" ");
      };
      const setVal = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const plain = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
      const filled: string[] = [];
      const missing: string[] = [];
      const done = new Set<string>();
      const controls = Array.from(root.querySelectorAll("input, textarea, select")).filter((e) => visible(e) && !["hidden", "checkbox", "radio", "file", "submit", "button", "password"].includes((e as HTMLInputElement).type));
      const textFields = controls.filter((e) => e.tagName !== "SELECT");
      textFields.forEach((el, i) => {
        const hint = labelOf(el);
        let kind = classify(hint);
        // sem rótulo claro: 1º campo = título; textareas na ordem descrição, passos, esperado
        if (kind === "other") {
          if (i === 0 && el.tagName !== "TEXTAREA") kind = "title";
          else if (el.tagName === "TEXTAREA") kind = (["description", "steps", "expected"] as const).find((k) => !done.has(k)) || "other";
        }
        if (kind === "other" || kind === "priority" || kind === "module" || done.has(kind)) return;
        const value = (v as any)[kind] as string;
        if (!value) return;
        setVal(el as HTMLInputElement, value);
        done.add(kind);
        filled.push(kind);
      });
      controls.filter((e) => e.tagName === "SELECT").forEach((el) => {
        const sel = el as HTMLSelectElement;
        const kind = classify(labelOf(el));
        const opts = Array.from(sel.options);
        let pick: HTMLOptionElement | undefined;
        if (kind === "priority") pick = opts.find((o) => v.priority.some((w) => plain(o.text).includes(plain(w))));
        else if (kind === "module") pick = opts.find((o) => plain(o.text) === plain(v.module)) || opts.find((o) => plain(o.text).includes(plain(v.module)));
        if (pick && pick.value !== "") {
          sel.value = pick.value;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          filled.push(kind);
        }
      });
      for (const el of controls) {
        const req = el.hasAttribute("required") || el.getAttribute("aria-required") === "true";
        const empty = !(el as HTMLInputElement).value;
        if (req && empty) missing.push(labelOf(el).trim().slice(0, 40) || "campo obrigatório");
      }
      return { filled, missing };
    },
    { v, classifySrc: CLASSIFY_SRC }
  );
}

async function clickSave(page: Page): Promise<boolean> {
  const re = /^\s*(salvar|criar|cadastrar|enviar|confirmar|adicionar|incluir|concluir)\b/i;
  const scoped = page.locator("[role=dialog] button, [aria-modal=true] button, .modal button, dialog[open] button").filter({ hasText: re }).last();
  const any = page.locator("button, [role=button], input[type=submit]").filter({ hasText: re }).last();
  const btn = (await scoped.count().catch(() => 0)) ? scoped : any;
  if (!(await btn.count().catch(() => 0))) return false;
  await btn.click({ timeout: 4000 }).catch(() => {});
  return true;
}

export async function sendToPthi(projectId: string, opts: { dryRun?: boolean; tag?: string } = {}): Promise<PthiResult> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Projeto não encontrado.");
  const cfg = await loadPthiConfig(projectId);
  if (!cfg.screenUrl) throw new Error("Informe o endereço da tela de cenários do PTHI.");
  const base = project.baseUrl || cfg.screenUrl;
  const env = await loadEnvKind(projectId);
  if (!writesAllowed(env, "manual", base)) {
    throw new Error("Este projeto está marcado como PRODUÇÃO (ou o endereço não parece de homologação). Para criar cenários no PTHI, marque o tipo de ambiente como Homologação/Teste na tela Autopilot.");
  }
  const auth = await getProjectAuth(project as any);
  if (!auth) throw new Error("Cadastre o login e a senha do PTHI em Massa de dados → Acessos (perfis).");

  const tag = opts.tag || getAutoTag();
  const dryRun = !!opts.dryRun;
  const sentMap = await loadSent(projectId);
  const all = await prisma.testCase.findMany({ where: { projectId, status: { not: "DEPRECATED" } }, orderBy: { createdAt: "asc" } });
  const pool = (all as any[]).filter((tc) => !/^\[E2E\]/.test(tc.title) && (cfg.includeAuto || !(tc.tags as string[] | null)?.includes("autopilot")));
  const todo = dryRun ? pool.slice(0, 1) : pool.filter((tc) => !sentMap[tc.id]).slice(0, 150);
  const result: PthiResult = { dryRun, screenUrl: cfg.screenUrl, total: todo.length, sent: 0, existing: 0, failed: 0, items: [] };
  if (!todo.length) return result;

  // com qual login cada cenário é criado: o padrão, um perfil escolhido, ou o perfil de cada caso
  const groups: { profile: string; auth: NonNullable<typeof auth>; cases: any[] }[] = [];
  const addGroup = async (name: string, cases: any[]) => {
    if (!cases.length) return;
    const a = name ? await authForProfile(project as any, name) : auth;
    if (!a) {
      for (const tc of cases) {
        result.items.push({ title: `${tag} ${tc.title}`.slice(0, 120), status: "falhou", detail: `O perfil “${name}” não tem login/senha em Massa de dados — cadastre esse perfil (o robô não envia com outro login).` });
        result.failed++;
      }
      return;
    }
    groups.push({ profile: a.profile || name, auth: a as any, cases });
  };
  if (cfg.profile === "__caso__") {
    const byProfile = new Map<string, any[]>();
    for (const tc of todo) {
      const k = profileFromText(tc.preconditions) || "";
      byProfile.set(k, [...(byProfile.get(k) || []), tc]);
    }
    for (const [k, list] of byProfile) await addGroup(k, list);
  } else {
    await addGroup(cfg.profile || "", todo);
  }

  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  try {
   for (const group of groups) {
    const context = await browser.newContext();
    try {
    const login = await performLogin(context, { ...group.auth, loginUrl: group.auth.loginUrl || base });
    if (/n[aã]o consegui|recus|incorret|inv[aá]lid/i.test(String((login as any)?.message || ""))) throw new Error(`Login no PTHI: ${(login as any).message}`);
    const page = await context.newPage();
    const httpBad: string[] = [];
    page.on("response", (r) => {
      const t = r.request().resourceType();
      if ((t === "xhr" || t === "fetch") && r.status() >= 400 && r.status() !== 401 && r.status() !== 403 && r.request().method() !== "GET") httpBad.push(`${r.request().method()} ${new URL(r.url()).pathname} → HTTP ${r.status()}`);
    });
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    const goList = async () => {
      await page.goto(cfg.screenUrl, { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    };
    for (const tc of group.cases) {
      const title = `${tag} ${tc.title}`.slice(0, 120);
      const item: PthiItem = { title, status: "falhou", detail: "" };
      result.items.push(item);
      try {
        await goList();
        if (!dryRun && (await page.getByText(title, { exact: false }).count().catch(() => 0)) > 0) {
          item.status = "ja-existia";
          item.detail = "Já está na lista do PTHI.";
          result.existing++;
          sentMap[tc.id] = title;
          continue;
        }
        if (!(await openCreate(page))) {
          item.detail = "Não achei o botão de criar (Novo/Criar/Adicionar/Cadastrar) nessa tela. Confira o endereço da tela de cenários.";
          result.failed++;
          continue;
        }
        const f = await fillForm(page, {
          title,
          description: `${tc.description || tc.title}\n(Enviado pelo QA Autopilot — tag ${tag})`.trim(),
          steps: stepsText(tc.steps),
          expected: expectedText(tc.steps),
          priority: PRIORITY_WORDS[String(tc.priority)] || [],
          module: String(tc.module || ""),
        });
        item.filled = f.filled;
        if (!f.filled.includes("title")) {
          item.detail = "Não achei o campo de título/nome do cenário no formulário.";
          result.failed++;
          continue;
        }
        if (f.missing.length) {
          item.detail = `Campos obrigatórios que não consegui preencher: ${f.missing.slice(0, 4).join(", ")}.`;
          result.failed++;
          await page.keyboard.press("Escape").catch(() => {});
          continue;
        }
        if (dryRun) {
          item.status = "ensaio";
          item.detail = `Ensaio: preenchi ${f.filled.join(", ")} e NÃO salvei.`;
          await page.keyboard.press("Escape").catch(() => {});
          continue;
        }
        httpBad.length = 0;
        if (!(await clickSave(page))) {
          item.detail = "Não achei o botão de salvar (Salvar/Criar/Cadastrar/Enviar).";
          result.failed++;
          continue;
        }
        await page.waitForTimeout(1000);
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
        if (httpBad.length) {
          item.detail = `O PTHI recusou ao salvar: ${httpBad.slice(0, 2).join("; ")}.`;
          result.failed++;
          continue;
        }
        await goList();
        if ((await page.getByText(title, { exact: false }).count().catch(() => 0)) > 0) {
          item.status = "enviado";
          item.detail = `Criado no PTHI (campos: ${f.filled.join(", ")}).`;
          result.sent++;
          sentMap[tc.id] = title;
        } else {
          item.detail = "Salvei sem erro, mas o cenário não apareceu na lista (a lista pode ter paginação ou filtro). Confira no PTHI.";
          result.failed++;
        }
      } catch (e: any) {
        item.detail = String(e?.message || e).slice(0, 160);
        result.failed++;
      }
    }
    } finally {
      await context.close().catch(() => {});
    }
   }
  } finally {
    await browser.close();
    if (!dryRun) await saveSent(projectId, sentMap);
  }
  return result;
}

/** Esquece o que já foi enviado (para reenviar tudo). */
export async function resetPthiSent(projectId: string): Promise<void> {
  await prisma.testData.deleteMany({ where: { projectId, kind: KIND, name: SENT } });
}
