import type { Browser, Frame, Page } from "playwright";
import { patchContext } from "./browser-compat";

/**
 * Lê caixas públicas de e-mail descartável (yopmail.com, tuamaeaquelaursa.com) para os testes de cadastro:
 * abre a caixa num contexto separado, espera a mensagem chegar e devolve o código/links.
 * Disponível nos scripts como `await lerEmail("qa123@yopmail.com")`.
 */

export interface MailResult {
  /** primeiro código numérico (4–8 dígitos) encontrado, ou "" */
  codigo: string;
  texto: string;
  links: string[];
}

const YOP = /(^|\.)yopmail\.(com|fr|net)$/i;
const URSA = /(^|\.)tuamaeaquelaursa\.com$/i;

export function extractCode(text: string): string {
  const t = text.replace(/\s+/g, " ");
  const labeled = t.match(/(?:c[oó]digo|code|token|pin|senha tempor[aá]ria|verifica[cç][aã]o)[^0-9]{0,40}(\d{4,8})\b/i);
  if (labeled) return labeled[1];
  const six = t.match(/\b(\d{6})\b/);
  if (six) return six[1];
  const any = t.match(/\b(\d{4,8})\b/);
  return any ? any[1] : "";
}

export function parseAddress(email: string): { name: string; domain: string } {
  const m = String(email).trim().match(/^([^@\s]+)@([^@\s]+)$/);
  if (!m) throw new Error(`lerEmail: endereço inválido "${email}"`);
  return { name: m[1].toLowerCase(), domain: m[2].toLowerCase() };
}

const frameTexts = async (page: Page): Promise<string> => {
  const parts: string[] = [];
  for (const f of page.frames()) parts.push(await f.evaluate(() => document.body?.innerText || "").catch(() => ""));
  return parts.join("\n");
};

async function readYopmail(page: Page, name: string, deadline: number): Promise<{ text: string; links: string[] } | null> {
  const open = () => page.goto(`https://yopmail.com/?login=${encodeURIComponent(name)}`, { waitUntil: "domcontentloaded" });
  await open();
  while (Date.now() < deadline) {
    const inbox: Frame | null = page.frame({ name: "ifinbox" });
    const msg = inbox ? await inbox.$("a.lm, .m a, div.m") : null;
    if (inbox && msg) {
      await msg.click().catch(() => {});
      await page.waitForTimeout(1500);
      const mail = page.frame({ name: "ifmail" });
      if (mail) {
        const text = await mail.evaluate(() => (document.querySelector("#mail") as HTMLElement | null)?.innerText || document.body.innerText || "").catch(() => "");
        const links = await mail.evaluate(() => Array.from(document.querySelectorAll("#mail a[href]")).map((a) => (a as HTMLAnchorElement).href)).catch(() => [] as string[]);
        if (text.trim()) return { text, links };
      }
    }
    await page.waitForTimeout(4000);
    await open();
  }
  return null;
}

async function readUrsa(page: Page, name: string, deadline: number): Promise<{ text: string; links: string[] } | null> {
  const open = () => page.goto(`https://tuamaeaquelaursa.com/${encodeURIComponent(name)}`, { waitUntil: "domcontentloaded" });
  await open();
  while (Date.now() < deadline) {
    await page.waitForTimeout(3000);
    let text = await frameTexts(page);
    if (extractCode(text) || /c[oó]digo|code|confirm/i.test(text.replace(/IMPORTANTE[\s\S]*$/i, ""))) {
      // tenta abrir a primeira mensagem da lista para ler o corpo inteiro
      const first = await page.$("main [role='listitem'], main li, main article, main tr, [class*='message'], [class*='mail']");
      if (first) {
        await first.click().catch(() => {});
        await page.waitForTimeout(1500);
        text = await frameTexts(page);
      }
      const links = await page.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map((a) => (a as HTMLAnchorElement).href)).catch(() => [] as string[]);
      return { text, links };
    }
    await open();
  }
  return null;
}

export async function readMailbox(browser: Browser, email: string, timeoutMs = 60000): Promise<MailResult> {
  const { name, domain } = parseAddress(email);
  const provider = YOP.test(domain) ? readYopmail : URSA.test(domain) ? readUrsa : null;
  if (!provider) throw new Error(`lerEmail: domínio "${domain}" não é suportado (use yopmail.com ou tuamaeaquelaursa.com)`);
  const context = await patchContext(await browser.newContext({ viewport: { width: 1280, height: 900 } }));
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const got = await provider(page, name, Date.now() + Math.max(5000, Math.min(timeoutMs, 180000)));
    if (!got) throw new Error(`lerEmail: nenhum e-mail chegou em ${email} em ${Math.round(timeoutMs / 1000)}s (o sistema enviou? a caixa é pública e pode ter captcha)`);
    return { codigo: extractCode(got.text), texto: got.text.slice(0, 4000), links: [...new Set(got.links)].slice(0, 30) };
  } finally {
    await context.close().catch(() => {});
  }
}
