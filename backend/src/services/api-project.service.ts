import JSZip from "jszip";
import { prisma } from "../config/db";
import { parseOpenApi, ApiModel } from "./api-spec.service";
import { generateApiTests, planApiCycles, ApiGenContext, ApiTest } from "./api-generator.service";
import { buildApiExport, ApiFormat, ExportOptions } from "./export";
import { stripTrailingSlash } from "../utils/url";
import { slug } from "./test-data.service";

/** A base da API é o servidor (ex.: http://localhost:3002), nunca o link do contrato nem da página de docs. */
export function checkBaseUrl(raw: string): string {
  const url = stripTrailingSlash(raw.trim()) as string;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("A URL base da API não é válida. Exemplo: http://localhost:3002");
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error("A URL base da API deve começar com http:// ou https://.");
  if (/\.(json|ya?ml)$/i.test(u.pathname) || /\/(api-docs|swagger(-ui)?|openapi|docs)(\/|$)/i.test(u.pathname)) {
    throw new Error("Isso parece o link do contrato ou da página de docs. Na URL base coloque só o servidor, por exemplo http://localhost:3002 (o link do contrato vai no campo de importar).");
  }
  return url;
}

/** Busca o contrato por URL (só http/https) com limite de tamanho e tempo. */
export async function fetchSpec(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) throw new Error("Informe uma URL http(s) para o contrato.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json, application/yaml, text/yaml, */*" } });
    if (!res.ok) throw new Error(`O servidor respondeu ${res.status} ao buscar o contrato.`);
    const text = await res.text();
    if (text.length > 5_000_000) throw new Error("O contrato é grande demais (limite 5 MB).");
    return text;
  } catch (err: any) {
    if (err?.name === "AbortError") throw new Error("Tempo esgotado ao buscar o contrato.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Importa/atualiza o contrato do projeto. */
export async function importSpec(projectId: string, input: { url?: string; text?: string; baseUrl?: string }) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Projeto não encontrado");
  const raw = input.text?.trim() ? input.text : input.url ? await fetchSpec(input.url) : "";
  if (!raw) throw new Error("Envie o contrato (arquivo OpenAPI/Swagger) ou a URL dele.");
  const model = parseOpenApi(raw);
  let baseUrl = input.baseUrl?.trim() ? checkBaseUrl(input.baseUrl) : "";
  if (!baseUrl) {
    const server = model.servers[0];
    if (server && /^https?:\/\//i.test(server)) baseUrl = stripTrailingSlash(server) as string;
    else if (project.baseUrl) baseUrl = stripTrailingSlash(project.baseUrl) + (server && server.startsWith("/") ? server : "");
  }
  if (!baseUrl) throw new Error("O contrato não informa o endereço da API. Preencha a URL base da API.");
  const data = { title: model.title, baseUrl, source: input.url || "upload", spec: model as any, endpoints: model.endpoints.length };
  const saved = await prisma.apiSpec.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
  return { saved, warnings: model.warnings };
}

export function contextOf(spec: any): ApiGenContext {
  return {
    baseUrl: stripTrailingSlash(spec.baseUrl) as string,
    allowWrites: !!spec.allowWrites,
    authHeader: spec.authHeader || "Authorization",
    authPrefix: spec.authPrefix ?? "Bearer ",
  };
}

export async function loadSpec(projectId: string) {
  return prisma.apiSpec.findUnique({ where: { projectId } });
}

export function summarize(spec: any) {
  const model = spec.spec as ApiModel;
  const { tests, skippedWrites } = generateApiTests(model, contextOf(spec));
  const kinds: Record<string, number> = {};
  tests.forEach((t) => (kinds[t.kind] = (kinds[t.kind] || 0) + 1));
  const tags = new Map<string, number>();
  model.endpoints.forEach((e) => tags.set(e.tag, (tags.get(e.tag) || 0) + 1));
  return {
    id: spec.id,
    title: spec.title,
    baseUrl: spec.baseUrl,
    source: spec.source,
    endpoints: spec.endpoints,
    secured: model.endpoints.filter((e) => e.secured).length,
    allowWrites: spec.allowWrites,
    authHeader: spec.authHeader,
    authPrefix: spec.authPrefix,
    tests: tests.length,
    skippedWrites,
    kinds,
    groups: [...tags.entries()].map(([name, endpoints]) => ({ name, endpoints })),
    updatedAt: spec.updatedAt,
  };
}

export async function buildApiZip(projectId: string, format: ApiFormat, options: Partial<ExportOptions> = {}) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  const spec = await loadSpec(projectId);
  if (!project || !spec) throw new Error("Importe o contrato da API antes de exportar.");
  const model = spec.spec as unknown as ApiModel;
  const ctx = contextOf(spec);
  const { tests } = generateApiTests(model, ctx);
  const cycles = planApiCycles(model, ctx);
  const { files, warnings } = await buildApiExport(
    { projectName: project.name, model, baseUrl: ctx.baseUrl, tests: tests as ApiTest[], authHeader: ctx.authHeader, cycles },
    format,
    options
  );
  const zip = new JSZip();
  const root = `${slug(project.name) || "projeto"}-api-${format}`;
  for (const [p, c] of files) zip.file(`${root}/${p}`, c);
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, fileName: `${root}.zip`, warnings, total: tests.length + cycles.length };
}
