import { query, execute } from "../database/connection";

const KEY = "help_ai_project_data";

/** Interruptor do admin: a IA pode receber a ESTRUTURA do projeto (nunca bugs). Desligado por padrão. */
export async function projectDataToAi(): Promise<boolean> {
  try {
    const r = await query<{ value: string }>("SELECT value FROM app_settings WHERE key=$1", [KEY]);
    return r[0]?.value === "1";
  } catch { return false; }
}

export async function setProjectDataToAi(on: boolean): Promise<void> {
  const ex = await query("SELECT key FROM app_settings WHERE key=$1", [KEY]);
  const v = on ? "1" : "0";
  if (ex.length) await execute("UPDATE app_settings SET value=$1 WHERE key=$2", [v, KEY]);
  else await execute("INSERT INTO app_settings (key,value) VALUES ($1,$2)", [KEY, v]);
}
