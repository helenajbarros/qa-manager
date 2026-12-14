import type { PageFinding } from "./exploratory.service";
import { relativePath } from "./autopilot-generator.service";

/**
 * "Mapa do sistema": o que o robô aprendeu (telas, itens de menu, campos). Fica guardado no relatório de cada
 * rodada; a rodada seguinte compara com ele para dizer o que é novidade (e então gerar e rodar os testes novos).
 */
export interface MapPage {
  path: string;
  title: string;
  fields: string[];
}
export interface SystemMap {
  pages: MapPage[];
  /** "Relatórios → /relatorios" */
  menu: string[];
}
export interface Novelties {
  newPages: string[];
  removedPages: string[];
  newMenu: string[];
  removedMenu: string[];
  newFields: { page: string; field: string }[];
}

export function buildMap(pages: PageFinding[], baseUrl: string): SystemMap {
  const mapPages: MapPage[] = pages.map((p) => ({
    path: relativePath(p.url, baseUrl).split("?")[0] || "/",
    title: p.title || "",
    fields: [...new Set((p.forms || []).flatMap((f) => f.fields.filter((x) => x.visible).map((x) => x.name || x.id || x.label || x.placeholder || "").filter(Boolean)))],
  }));
  const menu = new Set<string>();
  for (const p of pages) for (const it of p.interactions || []) if (it.kind === "nav" && it.urlAfter) menu.add(`${it.label} → ${relativePath(it.urlAfter, baseUrl).split("?")[0] || "/"}`);
  return { pages: mapPages, menu: [...menu].sort() };
}

/** Compara com a rodada anterior. Sem rodada anterior (primeira vez), não há "novidade" para dizer. */
export function diffMaps(prev: SystemMap | undefined | null, cur: SystemMap): Novelties | null {
  if (!prev || !Array.isArray(prev.pages)) return null;
  const prevPaths = new Set(prev.pages.map((p) => p.path));
  const curPaths = new Set(cur.pages.map((p) => p.path));
  const prevMenu = new Set(prev.menu || []);
  const curMenu = new Set(cur.menu);
  const prevFields = new Map(prev.pages.map((p) => [p.path, new Set(p.fields)]));
  const newFields: { page: string; field: string }[] = [];
  for (const p of cur.pages) {
    const before = prevFields.get(p.path);
    if (!before) continue; // tela nova: já aparece em newPages
    for (const f of p.fields) if (!before.has(f)) newFields.push({ page: p.path, field: f });
  }
  return {
    newPages: [...curPaths].filter((p) => !prevPaths.has(p)),
    removedPages: [...prevPaths].filter((p) => !curPaths.has(p)),
    newMenu: [...curMenu].filter((m) => !prevMenu.has(m)),
    removedMenu: [...prevMenu].filter((m) => !curMenu.has(m)),
    newFields,
  };
}

export function hasNovelties(n: Novelties | null): boolean {
  return !!n && (n.newPages.length + n.removedPages.length + n.newMenu.length + n.removedMenu.length + n.newFields.length > 0);
}
