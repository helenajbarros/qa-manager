import { query, execute, USE_PG } from "./connection";

/** Recuperação de senha (só o hash do código é guardado) e preferência de notificação por e-mail. */
export async function addPasswordResetAndMailPrefs(): Promise<void> {
  if (USE_PG) {
    await query(`CREATE TABLE IF NOT EXISTS password_resets (
      id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_email BOOLEAN NOT NULL DEFAULT true;`).catch(() => {});
  } else {
    await execute(`CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`, []).catch(() => {});
    await execute(`ALTER TABLE users ADD COLUMN notify_email INTEGER NOT NULL DEFAULT 1`, []).catch(() => {});
  }
  console.log("[DB] password_resets / notify_email OK");
}
