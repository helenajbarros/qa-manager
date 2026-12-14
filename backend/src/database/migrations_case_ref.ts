import { query, execute, USE_PG } from "./connection";

/** "Código do robô" do caso: identificação interna que o QA Autopilot usa para reconhecer o caso e não criar cópia. */
export async function addCaseRef(): Promise<void> {
  if (USE_PG) {
    await query(`ALTER TABLE test_cases ADD COLUMN IF NOT EXISTS ref_externa TEXT;`).catch(() => {});
  } else {
    await execute(`ALTER TABLE test_cases ADD COLUMN ref_externa TEXT`, []).catch(() => {});
  }
  console.log("[DB] test_cases.ref_externa OK");
}
