/**
 * Evidências por link: o robô sobe o print/HAR e só o LINK vai no bug, então nem o ClickUp nem o banco do QA Manager guardam arquivo.
 * Dois destinos possíveis (sem nenhum configurado, nada muda: os arquivos ficam locais):
 *  - Google Drive de uma conta do robô, via um mini-script (Apps Script) — DRIVE_UPLOAD_URL + DRIVE_UPLOAD_SECRET (sem cartão);
 *  - Cloudflare R2 (compatível com S3) — R2_*. Assinatura AWS SigV4 feita aqui mesmo (sem dependência nova).
 * Compressão via "sharp" só se estiver instalado.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";

const env = () => ({
  account: process.env.R2_ACCOUNT_ID || "",
  key: process.env.R2_ACCESS_KEY_ID || "",
  secret: process.env.R2_SECRET_ACCESS_KEY || "",
  bucket: process.env.R2_BUCKET || "",
  base: (process.env.R2_PUBLIC_URL || "").replace(/\/$/, ""),
});
export const r2Enabled = (): boolean => { const e = env(); return !!(e.account && e.key && e.secret && e.bucket && /^https:\/\//i.test(e.base)); };
const drive = () => ({ url: process.env.DRIVE_UPLOAD_URL || "", secret: process.env.DRIVE_UPLOAD_SECRET || "" });
export const driveEnabled = (): boolean => { const d = drive(); return /^https:\/\/script\.google\.com\//i.test(d.url) && d.secret.length >= 12; };
const DRIVE_VIEW = /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)\/view/;
export const storageEnabled = (): boolean => r2Enabled() || driveEnabled();
export const storageProvider = (): "r2" | "drive" | null => (r2Enabled() ? "r2" : driveEnabled() ? "drive" : null);
/** É um link que ESTE robô gerou (R2 ou Drive)? Só desses ele apaga. */
export const isStoredUrl = (u?: string | null): boolean => !!u && ((r2Enabled() && String(u).startsWith(env().base + "/")) || (driveEnabled() && DRIVE_VIEW.test(String(u))));
export const isR2Url = isStoredUrl;

async function driveCall(body: Record<string, unknown>): Promise<any> {
  const res = await fetch(drive().url, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ secret: drive().secret, ...body }), redirect: "follow", signal: AbortSignal.timeout(60000) });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(`Drive ${j?.error || res.status}`);
  return j;
}
export const keepDaysAfterClose = (): number => Math.max(1, Number(process.env.EVIDENCE_KEEP_DAYS_AFTER_CLOSE || 5) || 5);

const hmac = (k: Buffer | string, d: string) => crypto.createHmac("sha256", k).update(d).digest();
const sha = (d: Buffer | string) => crypto.createHash("sha256").update(d).digest("hex");

/** Requisição assinada (SigV4, região "auto") para o endpoint S3 do R2. */
export async function r2Request(method: "PUT" | "DELETE", objectKey: string, body?: Buffer, contentType?: string): Promise<void> {
  const e = env();
  const host = `${e.account}.r2.cloudflarestorage.com`;
  const uri = `/${e.bucket}/${objectKey.split("/").map(encodeURIComponent).join("/")}`;
  const now = new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amz.slice(0, 8);
  const payloadHash = sha(body || "");
  const headers: Record<string, string> = { host, "x-amz-content-sha256": payloadHash, "x-amz-date": amz };
  if (contentType) headers["content-type"] = contentType;
  const names = Object.keys(headers).sort();
  const canonical = [method, uri, "", names.map((n) => `${n}:${headers[n]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${date}/auto/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha(canonical)].join("\n");
  const sigKey = hmac(hmac(hmac(hmac("AWS4" + e.secret, date), "auto"), "s3"), "aws4_request");
  const signature = crypto.createHmac("sha256", sigKey).update(toSign).digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${e.key}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
  const res = await fetch(`https://${host}${uri}`, { method, headers, body: body as any, signal: AbortSignal.timeout(30000) });
  if (!res.ok && !(method === "DELETE" && res.status === 404)) throw new Error(`R2 ${method} ${res.status}`);
}

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".har": "application/json", ".mp4": "video/mp4", ".webm": "video/webm" };
const UPLOADS_ROOT = path.resolve(__dirname, "..", "..", "uploads");

/** Sobe um arquivo de /uploads e devolve o link público. Se o R2 não estiver ligado ou falhar, devolve o caminho original (nada quebra). */
export async function publishFile(localUrl: string | undefined | null, projectId: string): Promise<string | undefined> {
  if (!localUrl) return undefined;
  if (!storageEnabled() || !localUrl.startsWith("/uploads/")) return localUrl;
  try {
    const file = path.resolve(UPLOADS_ROOT, localUrl.replace(/^\/uploads\//, ""));
    if (!file.startsWith(UPLOADS_ROOT) || !fs.existsSync(file)) return localUrl;
    let data: Buffer = fs.readFileSync(file);
    let ext = path.extname(file).toLowerCase();
    if (ext === ".png") {
      try { // print comprimido: bem menor e abre no navegador igual
        const sharp: any = (await import("sharp" as any)).default;
        data = await sharp(data).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
        ext = ".webp";
      } catch { /* sem sharp: sobe o PNG original */ }
    }
    const month = new Date().toISOString().slice(0, 7);
    const name = `${crypto.randomUUID()}${ext}`;
    if (storageProvider() === "r2") {
      const objectKey = `evidence/${projectId}/${month}/${name}`;
      await r2Request("PUT", objectKey, data, TYPES[ext] || "application/octet-stream");
      return `${env().base}/${objectKey}`;
    }
    const up = await driveCall({ action: "put", name, mime: TYPES[ext] || "application/octet-stream", data: data.toString("base64") });
    return `https://drive.google.com/file/d/${up.id}/view`;
  } catch {
    return localUrl;
  }
}

/** Apaga do R2 um arquivo pelo link público (só os links que começam com o endereço público configurado). */
export async function deleteByUrl(url: string): Promise<boolean> {
  if (!isStoredUrl(url)) return false;
  const dm = String(url).match(DRIVE_VIEW);
  if (dm && driveEnabled()) { await driveCall({ action: "delete", id: dm[1] }); return true; }
  const objectKey = decodeURIComponent(String(url).slice(env().base.length + 1).split("?")[0]);
  if (!objectKey.startsWith("evidence/")) return false;
  await r2Request("DELETE", objectKey);
  return true;
}

/** Teste de configuração: sobe um arquivinho, confere o link público e apaga. */
export async function testStorage(): Promise<{ ok: boolean; message: string }> {
  if (driveEnabled() && !r2Enabled()) {
    try {
      const up = await driveCall({ action: "put", name: `teste-${crypto.randomUUID()}.txt`, mime: "text/plain", data: Buffer.from("teste").toString("base64") });
      await driveCall({ action: "delete", id: up.id }).catch(() => {});
      return { ok: true, message: "Google Drive funcionando: o script gravou um arquivo de teste na pasta do robô e apagou." };
    } catch (e: any) {
      return { ok: false, message: `Não consegui falar com o script do Drive (${String(e?.message || e).slice(0, 80)}). Confira DRIVE_UPLOAD_URL, o segredo e se a implantação está como "Qualquer pessoa".` };
    }
  }
  if (!r2Enabled()) return { ok: false, message: "Nada configurado: preencha DRIVE_UPLOAD_URL e DRIVE_UPLOAD_SECRET (Google Drive) ou as variáveis R2_* no .env." };
  const objectKey = `evidence/_teste/${crypto.randomUUID()}.har`;
  try {
    await r2Request("PUT", objectKey, Buffer.from('{"teste":true}'), "application/json");
    const url = `${env().base}/${objectKey}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    await r2Request("DELETE", objectKey).catch(() => {});
    if (!res || !res.ok) return { ok: false, message: `Subiu, mas o link público não abriu (${res ? res.status : "sem resposta"}). Ligue o acesso público do bucket (domínio r2.dev) e confira R2_PUBLIC_URL.` };
    return { ok: true, message: "Armazenamento funcionando: subiu, abriu pelo link público e apagou." };
  } catch (e: any) {
    return { ok: false, message: `Não consegui gravar no R2 (${String(e?.message || e).slice(0, 80)}). Confira as chaves e o nome do bucket.` };
  }
}
