/**
 * Matriz de permissões declarada por quem conhece o sistema: para cada perfil, o que ele acessa e onde pode
 * criar, editar e excluir. O robô entra com cada perfil e confere SEM alterar dados: a tela abre ou é negada?
 * os botões de criar/editar/excluir aparecem ou não? Divergência vira achado (e bug).
 */
import { chromium, Page } from "playwright";
import { prisma } from "../config/db";
import { AuthConfig, performLogin } from "./exploratory.service";
import { patchContext } from "./browser-compat";
import { classifyProbe, AccessState } from "./access-matrix.service";

export interface ProfilePerm {
  access: string[]; // telas que abre
  deny: string[]; // telas que NÃO deve abrir
  create: string[]; // telas onde pode criar
  edit: string[];
  remove: string[];
}
export type PermMatrix = Record<string, ProfilePerm>;

const FIELDS = ["access", "deny", "create", "edit", "remove"] as const;

function list(raw: unknown): string[] {
  const src = Array.isArray(raw) ? raw : String(raw ?? "").split(/[\n;,]+/);
  const out: string[] = [];
  for (const x of src) {
    const t = String(x ?? "").replace(/^["'“”\s]+|["'“”\s]+$/g, "").trim().slice(0, 120);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 60) break;
  }
  return out;
}

export function normalizeMatrix(raw: unknown): PermMatrix {
  const out: PermMatrix = {};
  const obj = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  for (const [name, v] of Object.entries(obj)) {
    const n = String(name).trim().slice(0, 60);
    if (!n) continue;
    const p: ProfilePerm = { access: [], deny: [], create: [], edit: [], remove: [] };
    for (const f of FIELDS) p[f] = list(v?.[f]);
    if (FIELDS.some((f) => p[f].length)) out[n] = p;
  }
  return out;
}

export async function loadMatrix(projectId: string): Promise<PermMatrix> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: "scope", name: "permissions" } } }).catch(() => null);
  return normalizeMatrix((row?.data as any)?.matrix);
}

export async function saveMatrix(projectId: string, raw: unknown): Promise<PermMatrix> {
  const matrix = normalizeMatrix(raw);
  if (!Object.keys(matrix).length) {
    await prisma.testData.deleteMany({ where: { projectId, kind: "scope", name: "permissions" } });
    return {};
  }
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "scope", name: "permissions" } },
    create: { projectId, kind: "scope", name: "permissions", data: { matrix } as any, source: "manual" },
    update: { data: { matrix } as any },
  });
  return matrix;
}

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** "/startups" casa com /startups e /startups/123; um nome ("Startups") casa com qualquer endereço que o contenha. */
export function screenMatches(entry: string, path: string): boolean {
  const e = entry.trim();
  if (!e) return false;
  if (e.startsWith("/")) {
    const a = e.replace(/\/+$/, "");
    return path === a || path === a + "/" || path.startsWith(a + "/");
  }
  return norm(path).includes(norm(e).replace(/\s+/g, "-")) || norm(path).includes(norm(e).replace(/\s+/g, ""));
}

const inList = (l: string[], path: string) => l.some((e) => screenMatches(e, path));

/** Todas as telas citadas que são endereços (as de nome só valem se o robô conhecer o endereço). */
export function screensToProbe(p: ProfilePerm, known: string[]): string[] {
  const out = new Set<string>();
  for (const f of FIELDS) for (const e of p[f]) {
    if (e.startsWith("/")) out.add(e.split("?")[0]);
    else for (const k of known) if (screenMatches(e, k)) out.add(k);
  }
  return [...out].slice(0, 40);
}

export interface ScreenObservation {
  path: string;
  state: AccessState;
  create: boolean; // vê botão de criar
  edit: boolean;
  remove: boolean;
}

export interface PermFinding {
  severity: "alto" | "médio";
  profile: string;
  path: string;
  kind: "acesso-indevido" | "acesso-negado" | "acao-indevida" | "acao-ausente";
  message: string;
}

const ACTION_PT = { create: "criar", edit: "editar", remove: "excluir" } as const;

/** Compara o que foi observado com o que foi declarado (função pura). */
export function evaluateProfile(profile: string, decl: ProfilePerm, seen: ScreenObservation[]): PermFinding[] {
  const out: PermFinding[] = [];
  for (const o of seen) {
    const shouldOpen = inList(decl.access, o.path) || inList(decl.create, o.path) || inList(decl.edit, o.path) || inList(decl.remove, o.path);
    const shouldDeny = inList(decl.deny, o.path);
    const opened = o.state === "aberta";
    if (shouldDeny && opened) {
      out.push({ severity: "alto", profile, path: o.path, kind: "acesso-indevido", message: `O perfil “${profile}” NÃO deveria acessar ${o.path}, mas a tela abriu. Possível falha de controle de acesso.` });
      continue;
    }
    if (shouldOpen && !opened && !shouldDeny) {
      out.push({ severity: "médio", profile, path: o.path, kind: "acesso-negado", message: `O perfil “${profile}” deveria acessar ${o.path}, mas a tela ${o.state === "login" ? "pediu login de novo" : o.state === "negada" ? "negou o acesso" : "deu erro"}.` });
      continue;
    }
    if (!opened) continue; // sem tela aberta não dá para conferir botões
    for (const act of ["create", "edit", "remove"] as const) {
      const allowed = inList(decl[act], o.path);
      const has = o[act];
      if (has && !allowed) {
        out.push({ severity: act === "remove" ? "alto" : "médio", profile, path: o.path, kind: "acao-indevida", message: `O perfil “${profile}” vê o botão de ${ACTION_PT[act]} em ${o.path}, mas não deveria poder ${ACTION_PT[act]} ali.` });
      } else if (!has && allowed) {
        out.push({ severity: "médio", profile, path: o.path, kind: "acao-ausente", message: `O perfil “${profile}” deveria poder ${ACTION_PT[act]} em ${o.path}, mas o botão não aparece.` });
      }
    }
  }
  return out;
}

const CREATE_RE = /^(novo|nova|criar|cadastrar|adicionar|incluir|\+)\b|^\+\s|\b(novo|nova)\s+\w+/i;
const EDIT_RE = /^(editar|alterar|atualizar|modificar|renomear)\b|\beditar\b/i;
const REMOVE_RE = /^(excluir|remover|apagar|deletar|anular)\b|\b(excluir|remover|apagar)\b/i;

/** Quais ações a tela oferece (olha textos, aria-label e title de botões/links visíveis; não clica em nada). */
export async function detectActions(page: Page): Promise<{ create: boolean; edit: boolean; remove: boolean }> {
  const labels: string[] = await page
    .evaluate(() => {
      const out: string[] = [];
      const vis = (e: Element) => {
        const r = (e as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e as HTMLElement).visibility !== "hidden";
      };
      for (const e of Array.from(document.querySelectorAll("button, a, [role=button], [role=menuitem], input[type=button], input[type=submit]"))) {
        if (!vis(e)) continue;
        const el = e as HTMLElement;
        for (const t of [el.innerText, el.getAttribute("aria-label"), el.getAttribute("title"), (el as HTMLInputElement).value]) {
          const s = String(t || "").replace(/\s+/g, " ").trim();
          if (s && s.length <= 40) out.push(s);
        }
        if (out.length > 400) break;
      }
      return out;
    })
    .catch(() => [] as string[]);
  return { create: labels.some((l) => CREATE_RE.test(l)), edit: labels.some((l) => EDIT_RE.test(l)), remove: labels.some((l) => REMOVE_RE.test(l)) };
}

export interface PermissionsReport {
  profiles: string[];
  rows: { profile: string; path: string; state: AccessState; create: boolean; edit: boolean; remove: boolean }[];
  findings: PermFinding[];
  notes: string[];
}

/** Entra com cada perfil declarado e observa as telas (somente leitura). */
export async function checkPermissions(
  baseUrl: string,
  loginUrl: string,
  matrix: PermMatrix,
  creds: { profile: string; username: string; password: string }[],
  knownPaths: string[]
): Promise<PermissionsReport> {
  const report: PermissionsReport = { profiles: [], rows: [], findings: [], notes: [] };
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  try {
    for (const [profile, decl] of Object.entries(matrix)) {
      const cred = creds.find((c) => norm(c.profile) === norm(profile) && c.username && c.password);
      if (!cred) {
        report.notes.push(`Perfil “${profile}”: não há login com esse nome em Massa de dados — não consegui conferir.`);
        continue;
      }
      const paths = screensToProbe(decl, knownPaths);
      if (!paths.length) {
        report.notes.push(`Perfil “${profile}”: nenhuma tela com endereço para conferir (use endereços como /startups).`);
        continue;
      }
      const context = await patchContext(await browser.newContext());
      try {
        const auth: AuthConfig = { loginUrl, username: cred.username, password: cred.password };
        const login = await performLogin(context, auth);
        if (/falhou|erro|não realizado|não tem tela de login/i.test(login.message)) {
          report.notes.push(`Perfil “${profile}”: login não funcionou (${login.message.slice(0, 120)}).`);
          continue;
        }
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        const seen: ScreenObservation[] = [];
        for (const p of paths) {
          try {
            const resp = await page.goto(new URL(p, baseUrl).href, { waitUntil: "domcontentloaded" });
            await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
            const finalPath = new URL(page.url()).pathname;
            const body = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
            const hasPwd = (await page.locator("input[type=password]").count().catch(() => 0)) > 0;
            const state = classifyProbe(p, finalPath, resp?.status() ?? 0, body, hasPwd);
            const acts = state === "aberta" ? await detectActions(page) : { create: false, edit: false, remove: false };
            seen.push({ path: p, state, ...acts });
          } catch {
            seen.push({ path: p, state: "erro", create: false, edit: false, remove: false });
          }
        }
        report.profiles.push(profile);
        for (const o of seen) report.rows.push({ profile, ...o });
        report.findings.push(...evaluateProfile(profile, decl, seen));
      } finally {
        await context.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return report;
}
