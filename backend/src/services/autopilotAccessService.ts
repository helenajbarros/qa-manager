import { query, execute, USE_PG } from "../database/connection";

const URL_KEY = "autopilot_url";

const truthy = (v: unknown) => v === true || v === 1 || v === "1" || v === "t" || v === "true";

/** Admin sempre pode; os demais só se o admin tiver marcado. */
export function canUseAutopilot(user: any): boolean {
  if (!user) return false;
  return user.role === "admin" || truthy(user.autopilot_access);
}

/** Só http e https; nunca javascript:, data: etc. Devolve "" para limpar. */
export function normalizeAutopilotUrl(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export async function setAccess(userId: number | string, on: boolean): Promise<void> {
  await execute("UPDATE users SET autopilot_access=$1 WHERE id=$2", [USE_PG ? on : on ? 1 : 0, userId]);
}

export async function getUrl(): Promise<string> {
  const r = await query<{ value: string }>("SELECT value FROM app_settings WHERE key=$1", [URL_KEY]);
  return r[0]?.value || "";
}

export async function setUrl(url: string): Promise<void> {
  const ex = await query("SELECT key FROM app_settings WHERE key=$1", [URL_KEY]);
  if (ex.length) await execute("UPDATE app_settings SET value=$1 WHERE key=$2", [url, URL_KEY]);
  else await execute("INSERT INTO app_settings (key,value) VALUES ($1,$2)", [URL_KEY, url]);
}
