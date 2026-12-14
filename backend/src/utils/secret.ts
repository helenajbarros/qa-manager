import crypto from "crypto";

/**
 * Criptografia de senhas de teste guardadas no banco (AES-256-GCM).
 * A chave deriva do JWT_SECRET — trocar o JWT_SECRET invalida as senhas
 * guardadas (elas precisam ser digitadas de novo; nada quebra, só volta vazio).
 * Valores sem o prefixo "enc:v1:" (dados antigos em texto puro) continuam
 * funcionando e passam a ser criptografados na próxima vez que forem salvos.
 */
const PREFIX = "enc:v1:";

function key(): Buffer {
  const secret = process.env.JWT_SECRET || "qa-autopilot-sem-segredo";
  return crypto.createHash("sha256").update(`qa-autopilot:${secret}`).digest();
}

export function isEncrypted(value: string | null | undefined): boolean {
  return !!value && value.startsWith(PREFIX);
}

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  if (isEncrypted(plain)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + [iv, tag, enc].map((b) => b.toString("base64")).join(".");
}

/** Devolve o texto original; "" se não for possível decifrar (chave trocada/dado corrompido). */
export function revealSecret(stored: string | null | undefined): string {
  if (!stored) return "";
  if (!isEncrypted(stored)) return stored; // legado em texto puro
  try {
    const [ivB, tagB, encB] = stored.slice(PREFIX.length).split(".");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB, "base64"));
    decipher.setAuthTag(Buffer.from(tagB, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(encB, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
