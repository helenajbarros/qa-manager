/**
 * Envio de e-mail (SMTP). Sem as variáveis abaixo, o envio fica DESLIGADO e o resto do sistema funciona igual.
 *   SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_FROM ("QA Manager <nome@empresa.com>"), SMTP_SECURE (true para 465)
 *   APP_PUBLIC_URL: endereço do site, usado nos links dos e-mails (ex.: https://helenajbarros.github.io/qa-manager)
 * Nunca derruba quem chamou: falha de envio vira "false" e uma linha no log (sem senha nem conteúdo).
 */
import nodemailer from "nodemailer";

export function mailEnabled(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export function appUrl(): string {
  return String(process.env.APP_PUBLIC_URL || "").trim().replace(/\/+$/, "");
}

/** Recuperação de senha precisa do envio e do endereço do site para montar o link. */
export function resetConfigured(): boolean {
  return mailEnabled() && !!appUrl();
}

export const escHtml = (s: string) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);

export interface MailInput { to: string; subject: string; text: string; html?: string }

export async function sendMail({ to, subject, text, html }: MailInput): Promise<boolean> {
  if (!mailEnabled() || !to) return false;
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
      // sem isso uma conexão travada deixa o envio pendurado para sempre
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
    await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text, html });
    return true;
  } catch (e) {
    console.error("[mail] falha ao enviar:", (e as Error).message);
    return false;
  }
}

/** Layout simples e legível em qualquer leitor de e-mail. */
export function wrapHtml(title: string, bodyHtml: string, footerText = ""): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111827">
<h2 style="font-size:18px;margin:0 0 12px">${escHtml(title)}</h2>
${bodyHtml}
${footerText ? `<p style="font-size:12px;color:#6b7280;margin-top:24px">${escHtml(footerText)}</p>` : ""}
</div>`;
}
