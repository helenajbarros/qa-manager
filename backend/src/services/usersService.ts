import { query, execute, USE_PG } from "../database/connection";
import crypto from "crypto";
import bcrypt from "bcrypt";
import jwt    from "jsonwebtoken";
import { sendMail, resetConfigured, appUrl, escHtml, wrapHtml } from "./mailService";

const SALT_ROUNDS = 10;
const JWT_SECRET  = process.env.JWT_SECRET || "qa_secret_fallback_change_in_production";
if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
  console.warn("[SEGURANÇA] JWT_SECRET não definido em produção — usando segredo padrão inseguro. Defina JWT_SECRET no ambiente.");
}
const JWT_EXPIRES = "8h";

function sha256hash(p: string): string {
  return crypto.createHash("sha256").update(p + "qa_salt_2024").digest("hex");
}

async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  if (stored.startsWith("$2b$") || stored.startsWith("$2a$")) return bcrypt.compare(plain, stored);
  return sha256hash(plain) === stored;
}

async function migratePasswordIfNeeded(userId: number, plain: string, stored: string): Promise<void> {
  if (stored.startsWith("$2b$") || stored.startsWith("$2a$")) return;
  const newHash = await bcrypt.hash(plain, SALT_ROUNDS);
  await execute("UPDATE users SET password=$1 WHERE id=$2", [newHash, userId]);
}

function generateToken(user: { id: number; role: string }): string {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

export function verifyToken(token: string): unknown {
  try { return jwt.verify(token, JWT_SECRET); } catch { return null; }
}

const COLS_BASE = "id,name,email,role,active,default_project_id,created_by_id,created_at";
const truthyFlag = (v: unknown) => v === true || v === 1 || v === "1" || v === "t" || v === "true";
/** acrescenta can_autopilot (admin sempre; os demais só se o admin liberou) */
function withAccess(u: any) {
  if (!u) return u;
  return { ...u, can_autopilot: u.role === "admin" || truthyFlag(u.autopilot_access) };
}
/** Tenta com as colunas mais novas e vai recuando: assim o login nunca quebra se uma migração ainda não rodou. */
async function selectUsers(where: string, params: any[], order = ""): Promise<any[]> {
  const sets = [
    `${COLS_BASE},notify_email,autopilot_access`,
    `${COLS_BASE},notify_email`,
    COLS_BASE,
  ];
  let lastErr: unknown;
  for (const cols of sets) {
    try { return (await query(`SELECT ${cols} FROM users ${where} ${order}`, params)) as any[]; }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export async function findAll() {
  return (await selectUsers("", [], "ORDER BY name")).map(withAccess);
}

export async function findById(id: number | string) {
  const rows = await selectUsers("WHERE id=$1", [id]);
  return withAccess(rows[0]);
}

export async function findByEmail(email: string) {
  const rows = await query("SELECT * FROM users WHERE email=$1", [email]);
  return rows[0];
}

export async function login(email: string, password: string) {
  const user = await findByEmail(email) as any;
  if (!user || !user.active) return null;
  const ok = await verifyPassword(password, user.password);
  if (!ok) return null;
  await migratePasswordIfNeeded(user.id, password, user.password);
  return { token: generateToken(user), user: await findById(user.id) };
}

export async function findByCreator(creatorId: number) {
  return (await selectUsers("WHERE id=$1 OR created_by_id=$1", [creatorId], "ORDER BY name")).map(withAccess);
}

export async function create({ name, email, password, role, default_project_id, created_by_id }: {
  name: string; email: string; password: string; role?: string;
  default_project_id?: number; created_by_id?: number;
}) {
  const hashed = await bcrypt.hash(password, SALT_ROUNDS);
  const rows = await query<{id: number}>("INSERT INTO users (name,email,password,role,default_project_id,created_by_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
    [name.trim(), email.trim().toLowerCase(), hashed, role || "viewer", default_project_id || null, created_by_id || null]);
  return findById(rows[0].id);
}

export async function update(id: number | string, { name, email, role, active, password, default_project_id }: any) {
  const rows = await query("SELECT * FROM users WHERE id=$1", [id]);
  const c = (rows[0] as any); if (!c) return null;
  const newPassword = password ? await bcrypt.hash(password, SALT_ROUNDS) : c.password;
  await execute("UPDATE users SET name=$1,email=$2,role=$3,active=$4,password=$5,default_project_id=$6 WHERE id=$7",
    [name?.trim() || c.name, email?.trim().toLowerCase() || c.email, role || c.role,
     active !== undefined ? (active ? 1 : 0) : c.active, newPassword,
     default_project_id !== undefined ? (default_project_id || null) : c.default_project_id, id]);
  return findById(id);
}

export async function remove(id: number | string) {
  return execute("DELETE FROM users WHERE id=$1", [id]);
}

export async function findAllForMentions() {
  return query("SELECT id, name FROM users ORDER BY name");
}


// ---------------------------------------------------------------------------------------------
// Recuperação de senha por e-mail. O código vai só por e-mail; no banco fica apenas o hash dele.
// ---------------------------------------------------------------------------------------------
export const RESET_MINUTES = 30;
const hashResetToken = (t: string) => crypto.createHash("sha256").update(String(t)).digest("hex");

/** Pede o link. Não revela se o e-mail existe (quem chama responde sempre igual). */
export async function requestPasswordReset(emailRaw: string): Promise<void> {
  const email = String(emailRaw || "").trim().toLowerCase();
  if (!email) return;
  const user = (await findByEmail(email)) as any;
  if (!user || !user.active) return;
  const now = new Date();
  // um pedido novo cancela os anteriores
  await execute("UPDATE password_resets SET used_at=$1 WHERE user_id=$2 AND used_at IS NULL", [now.toISOString(), user.id]);
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(now.getTime() + RESET_MINUTES * 60 * 1000);
  await execute("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2,$3)", [user.id, hashResetToken(token), expires.toISOString()]);
  const link = `${appUrl()}/reset-password?token=${token}`;
  const text = `Olá, ${user.name}.\n\nRecebemos um pedido para redefinir a sua senha no QA Manager. Abra o link abaixo (vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez):\n\n${link}\n\nSe este e-mail chegou na caixa de spam, clique em \"Não é spam\" para receber os próximos avisos na caixa de entrada.\n\nSe não foi você, ignore este e-mail: a sua senha continua a mesma.`;
  const html = wrapHtml(
    "Redefinir a sua senha",
    `<p>Olá, ${escHtml(user.name)}.</p><p>Recebemos um pedido para redefinir a sua senha no QA Manager. O link vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez.</p><p><a href="${escHtml(link)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Escolher nova senha</a></p><p style="font-size:12px;color:#6b7280;word-break:break-all">Se o botão não abrir, copie este endereço: ${escHtml(link)}</p>`,
    "Se este e-mail chegou na caixa de spam, clique em \"Não é spam\" para receber os próximos avisos na caixa de entrada. Se não foi você, ignore este e-mail: a sua senha continua a mesma."
  );
  await sendMail({ to: user.email, subject: "QA Manager: redefinir a sua senha", text, html });
}

export function resetAvailable(): boolean { return resetConfigured(); }

/** Troca a senha com o código recebido. "invalid" = código errado, usado ou vencido; "weak" = senha curta. */
export async function resetPassword(token: string, newPassword: string): Promise<"ok" | "invalid" | "weak"> {
  if (!token || typeof token !== "string") return "invalid";
  const rows = (await query("SELECT * FROM password_resets WHERE token_hash=$1", [hashResetToken(token)])) as any[];
  const row = rows[0];
  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) return "invalid";
  if (typeof newPassword !== "string" || newPassword.length < 8) return "weak";
  const hashed = await bcrypt.hash(newPassword, SALT_ROUNDS);
  await execute("UPDATE users SET password=$1 WHERE id=$2", [hashed, row.user_id]);
  await execute("UPDATE password_resets SET used_at=$1 WHERE user_id=$2 AND used_at IS NULL", [new Date().toISOString(), row.user_id]);
  return "ok";
}

export async function setNotifyEmail(userId: number, on: boolean): Promise<void> {
  // PostgreSQL usa BOOLEAN; SQLite usa 0/1
  await execute("UPDATE users SET notify_email=$1 WHERE id=$2", [USE_PG ? on : on ? 1 : 0, userId]);
}
