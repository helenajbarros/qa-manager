import { chromium } from "playwright";
import { Document, Packer, Paragraph, HeadingLevel, ImageRun, ExternalHyperlink, TextRun } from "docx";
import PptxGenJS from "pptxgenjs";
import { PNG } from "pngjs";
import fs from "fs";
import path from "path";

/**
 * Exporta os documentos gerados pelo Agente de Documentação (Markdown)
 * para PDF, DOCX e PPTX — pra quem recebe o report não precisar abrir
 * Markdown (cliente, gerente, reunião de status).
 *
 * Suporta um bloco de imagem `![alt](/uploads/...)` no Markdown — usado
 * pelo relatório de bugs pra embutir os prints de evidência de verdade,
 * não só um link. O caminho é resolvido a partir da pasta uploads local
 * do backend (mesma onde o Executor/Visual/Exploratório salvam os
 * screenshots).
 */

const UPLOADS_ROOT = path.join(__dirname, "..", "..", "uploads");

function resolveUploadPath(url: string): string {
  return path.join(UPLOADS_ROOT, url.replace(/^\/uploads\//, ""));
}

function readImageIfExists(url: string): Buffer | null {
  try {
    const filePath = resolveUploadPath(url);
    if (!filePath.startsWith(UPLOADS_ROOT)) return null; // guarda contra path traversal
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

function getPngDimensions(buffer: Buffer): { width: number; height: number } | null {
  try {
    const png = PNG.sync.read(buffer);
    return { width: png.width, height: png.height };
  } catch {
    return null;
  }
}

type MdBlock =
  | { type: "h1" | "h2" | "h3"; text: string }
  | { type: "li"; text: string }
  | { type: "p"; text: string }
  | { type: "img"; alt: string; url: string }
  | { type: "link"; text: string; url: string }
  | { type: "blank" };

function parseMarkdown(md: string): MdBlock[] {
  return md.split("\n").map((line): MdBlock => {
    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) return { type: "img", alt: imgMatch[1], url: imgMatch[2] };
    const linkMatch = line.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) return { type: "link", text: linkMatch[1], url: linkMatch[2] };
    if (line.startsWith("### ")) return { type: "h3", text: line.slice(4) };
    if (line.startsWith("## ")) return { type: "h2", text: line.slice(3) };
    if (line.startsWith("# ")) return { type: "h1", text: line.slice(2) };
    if (line.startsWith("- ") || line.startsWith("* ")) return { type: "li", text: line.slice(2) };
    if (line.trim() === "") return { type: "blank" };
    return { type: "p", text: line };
  });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- PDF (renderiza HTML no Chromium headless já usado pelo Executor/Exploratório) ---

function markdownToHtml(title: string, markdown: string): string {
  const blocks = parseMarkdown(markdown);
  let body = "";
  let inList = false;

  for (const b of blocks) {
    if (b.type === "li") {
      if (!inList) {
        body += "<ul>";
        inList = true;
      }
      body += `<li>${escapeHtml(b.text)}</li>`;
      continue;
    }
    if (inList) {
      body += "</ul>";
      inList = false;
    }
    if (b.type === "h1") body += `<h1>${escapeHtml(b.text)}</h1>`;
    else if (b.type === "h2") body += `<h2>${escapeHtml(b.text)}</h2>`;
    else if (b.type === "h3") body += `<h3>${escapeHtml(b.text)}</h3>`;
    else if (b.type === "p") body += `<p>${escapeHtml(b.text)}</p>`;
    else if (b.type === "img") {
      const buffer = readImageIfExists(b.url);
      if (buffer) {
        const base64 = buffer.toString("base64");
        body += `<img class="evidence" src="data:image/png;base64,${base64}" alt="${escapeHtml(b.alt)}" />`;
      } else {
        body += `<p class="missing-evidence">[Evidência indisponível: ${escapeHtml(b.url)}]</p>`;
      }
    } else if (b.type === "link") {
      body += `<p><a href="${escapeHtml(b.url)}" target="_blank" rel="noopener">${escapeHtml(b.text)}</a></p>`;
    }
  }
  if (inList) body += "</ul>";

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { font-family: Helvetica, Arial, sans-serif; color: #1a1a1a; padding: 36px; line-height: 1.55; font-size: 13px; }
    h1 { font-size: 22px; border-bottom: 2px solid #6366f1; padding-bottom: 10px; margin-bottom: 16px; }
    h2 { font-size: 17px; color: #4338ca; margin-top: 22px; }
    h3 { font-size: 14px; color: #4338ca; margin-top: 14px; }
    li { margin-bottom: 4px; }
    p { margin: 6px 0; }
    img.evidence { max-width: 100%; border: 1px solid #ddd; border-radius: 6px; margin: 10px 0; display: block; }
    .missing-evidence { color: #999; font-style: italic; }
    a { color: #4338ca; text-decoration: underline; }
  </style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
}

export async function exportToPdf(title: string, markdown: string): Promise<Buffer> {
  const html = markdownToHtml(title, markdown);
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    const buffer = await page.pdf({
      format: "A4",
      margin: { top: "18mm", bottom: "18mm", left: "15mm", right: "15mm" },
    });
    return buffer;
  } finally {
    await browser.close();
  }
}

// --- DOCX ---

export async function exportToDocx(title: string, markdown: string): Promise<Buffer> {
  const blocks = parseMarkdown(markdown);
  const children: Paragraph[] = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  const MAX_WIDTH = 480;

  for (const b of blocks) {
    if (b.type === "h1") children.push(new Paragraph({ text: b.text, heading: HeadingLevel.HEADING_1 }));
    else if (b.type === "h2") children.push(new Paragraph({ text: b.text, heading: HeadingLevel.HEADING_2 }));
    else if (b.type === "h3") children.push(new Paragraph({ text: b.text, heading: HeadingLevel.HEADING_3 }));
    else if (b.type === "li") children.push(new Paragraph({ text: b.text, bullet: { level: 0 } }));
    else if (b.type === "p") children.push(new Paragraph({ text: b.text }));
    else if (b.type === "img") {
      const buffer = readImageIfExists(b.url);
      const dimensions = buffer ? getPngDimensions(buffer) : null;
      if (buffer && dimensions) {
        const scale = Math.min(1, MAX_WIDTH / dimensions.width);
        children.push(
          new Paragraph({
            children: [
              new ImageRun({
                type: "png",
                data: buffer,
                transformation: {
                  width: Math.round(dimensions.width * scale),
                  height: Math.round(dimensions.height * scale),
                },
              }),
            ],
          })
        );
      } else {
        children.push(new Paragraph({ text: `[Evidência indisponível: ${b.url}]` }));
      }
    } else if (b.type === "link") {
      children.push(
        new Paragraph({
          children: [
            new ExternalHyperlink({
              link: b.url,
              children: [
                new TextRun({ text: b.text, style: "Hyperlink", color: "4338CA", underline: {} }),
              ],
            }),
          ],
        })
      );
    } else children.push(new Paragraph({ text: "" }));
  }

  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

// --- PPTX (cada H1/H2 vira um slide novo; H3/parágrafos/listas viram bullets) ---

export async function exportToPptx(title: string, markdown: string): Promise<Buffer> {
  const blocks = parseMarkdown(markdown);
  const pptx = new PptxGenJS();

  const titleSlide = pptx.addSlide();
  titleSlide.addText(title, {
    x: 0.5,
    y: 2.2,
    w: 9,
    h: 1.5,
    fontSize: 32,
    bold: true,
    align: "center",
  });

  let currentSlide: PptxGenJS.Slide | null = null;
  let bulletBuffer: string[] = [];

  function flush() {
    if (currentSlide && bulletBuffer.length > 0) {
      currentSlide.addText(
        bulletBuffer.map((text) => ({ text, options: { bullet: true, fontSize: 14 } })),
        { x: 0.5, y: 1.3, w: 9, h: 5.2 }
      );
    }
    bulletBuffer = [];
  }

  for (const b of blocks) {
    if (b.type === "h1" || b.type === "h2") {
      flush();
      currentSlide = pptx.addSlide();
      currentSlide.addText(b.text, { x: 0.5, y: 0.4, w: 9, h: 0.8, fontSize: 24, bold: true });
    } else if (b.type === "h3") {
      if (!currentSlide) currentSlide = pptx.addSlide();
      bulletBuffer.push(b.text.toUpperCase());
    } else if ((b.type === "li" || b.type === "p") && b.text.trim()) {
      if (!currentSlide) currentSlide = pptx.addSlide();
      bulletBuffer.push(b.text);
    } else if (b.type === "link") {
      if (!currentSlide) currentSlide = pptx.addSlide();
      bulletBuffer.push(`${b.text}: ${b.url}`);
    }
  }
  flush();

  const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  return buffer;
}
