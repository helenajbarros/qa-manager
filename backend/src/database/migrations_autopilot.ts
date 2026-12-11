import { query, execute, USE_PG } from "./connection";

/** Acesso ao Autopilot por pessoa. Começa desligado para todos; o admin sempre tem acesso. */
export async function addAutopilotAccess(): Promise<void> {
  if (USE_PG) {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS autopilot_access BOOLEAN NOT NULL DEFAULT false;`).catch(() => {});
  } else {
    await execute(`ALTER TABLE users ADD COLUMN autopilot_access INTEGER NOT NULL DEFAULT 0`, []).catch(() => {});
  }
  console.log("[DB] autopilot_access OK");
}
