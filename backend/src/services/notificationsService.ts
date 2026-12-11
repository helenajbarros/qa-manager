import { query, execute } from "../database/connection";
import { sendMail, mailEnabled, appUrl, escHtml, wrapHtml } from "./mailService";

interface NotifInput { user_id: number; type: string; message: string; link?: string; }

export async function create({ user_id, type, message, link }: NotifInput): Promise<void> {
  if (!user_id) return;
  try { await execute("INSERT INTO notifications (user_id, type, message, link) VALUES ($1,$2,$3,$4)", [user_id, type, message, link || null]); }
  catch(_) {}
  // cópia por e-mail para quem não está olhando o sistema (só se o envio estiver configurado e a pessoa não tiver desligado)
  void emailCopy(user_id, message, link, type).catch(() => {});
}

const SUBJECT_BY_TYPE: Record<string, string> = { assigned: "Bug atribuído a você", mention: "Você foi mencionado" };

/** Manda a notificação também por e-mail. Nunca lança erro e nunca atrasa quem chamou. */
export async function emailCopy(user_id: number, message: string, link?: string, type = ""): Promise<boolean> {
  if (!mailEnabled()) return false;
  try {
    const rows = (await query("SELECT name,email,active,notify_email FROM users WHERE id=$1", [user_id])) as any[];
    const u = rows[0];
    if (!u || !u.active || !u.email) return false;
    if (u.notify_email === false || u.notify_email === 0 || u.notify_email === "0") return false;
    const base = appUrl();
    const url = link ? (/^https?:\/\//i.test(link) ? link : base ? `${base}${link.startsWith("/") ? "" : "/"}${link}` : "") : "";
    const subject = `QA Manager: ${SUBJECT_BY_TYPE[type] || String(message).slice(0, 80)}`;
    const text = `${message}${url ? `\n\nAbrir: ${url}` : ""}\n\nSe este e-mail chegou na caixa de spam, clique em \"Não é spam\" para receber os próximos avisos na caixa de entrada.\n\nPara parar de receber estes e-mails, desative "Receber notificações por e-mail" no menu lateral do QA Manager.`;
    const html = wrapHtml("QA Manager", `<p>${escHtml(message)}</p>${url ? `<p><a href="${escHtml(url)}">Abrir no QA Manager</a></p>` : ""}`, 'Se este e-mail chegou na caixa de spam, clique em "Não é spam" para receber os próximos avisos na caixa de entrada. Para parar de receber estes e-mails, desative "Receber notificações por e-mail" no menu lateral do QA Manager.');
    return await sendMail({ to: u.email, subject, text, html });
  } catch {
    return false;
  }
}

export async function findByUser(user_id: number) {
  return query("SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50", [user_id]);
}

export async function markRead(id: number, user_id: number): Promise<void> {
  await execute("UPDATE notifications SET read=true WHERE id=$1 AND user_id=$2", [id, user_id]);
}

export async function markAllRead(user_id: number): Promise<void> {
  await execute("UPDATE notifications SET read=true WHERE user_id=$1", [user_id]);
}

export async function countUnread(user_id: number): Promise<number> {
  const rows = await query<{total: string}>("SELECT COUNT(*) AS total FROM notifications WHERE user_id=$1 AND read=false", [user_id]);
  return parseInt(rows[0]?.total || "0");
}
