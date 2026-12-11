import { query, execute, USE_PG } from "./connection";

/** Conhecimento por projeto (ex.: o que o robô aprendeu sobre o sistema). Só texto; usado pelo chat de ajuda. */
export async function addProjectKnowledge(): Promise<void> {
  if (USE_PG) {
    await query(`CREATE TABLE IF NOT EXISTS project_knowledge (
      id SERIAL PRIMARY KEY, project_id INTEGER NOT NULL, source TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(project_id, source, title));`).catch(() => {});
  } else {
    await execute(`CREATE TABLE IF NOT EXISTS project_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, source TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(project_id, source, title))`, []).catch(() => {});
  }
  console.log("[DB] project_knowledge OK");
}
