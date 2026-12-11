import yaml from "js-yaml";

/**
 * Lê um contrato OpenAPI 3.x ou Swagger 2.0 (JSON ou YAML) e devolve um modelo
 * simples e estável: endpoints com parâmetros, corpo, respostas e se exigem
 * autenticação. É esse modelo que o gerador de testes usa.
 */

export interface Schema {
  type?: string;
  format?: string;
  enum?: unknown[];
  example?: unknown;
  default?: unknown;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  nullable?: boolean;
}

export interface ApiParam {
  name: string;
  in: "path" | "query" | "header";
  required: boolean;
  schema: Schema;
}

export interface ApiEndpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  path: string;
  operationId?: string;
  summary?: string;
  tag: string;
  params: ApiParam[];
  body?: { required: boolean; contentType: string; schema: Schema };
  /** código de resposta → schema do corpo JSON (se declarado) */
  responses: Record<string, Schema | null>;
  secured: boolean;
}

export interface ApiModel {
  title: string;
  version: string;
  servers: string[];
  endpoints: ApiEndpoint[];
  warnings: string[];
}

const METHODS = ["get", "post", "put", "patch", "delete", "head"] as const;
const MAX_DEPTH = 6;

export function parseSpecText(text: string): any {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("O contrato está vazio.");
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      const doc = yaml.load(trimmed);
      if (doc && typeof doc === "object") return doc;
    } catch (err: any) {
      throw new Error(`Não consegui ler o contrato como JSON nem YAML: ${err?.message || err}`);
    }
    throw new Error("O contrato não é um objeto JSON/YAML válido.");
  }
}

function resolveRef(doc: any, ref: string): any {
  if (!ref.startsWith("#/")) return undefined; // só referências internas
  return ref
    .slice(2)
    .split("/")
    .reduce((acc, part) => (acc == null ? acc : acc[part.replace(/~1/g, "/").replace(/~0/g, "~")]), doc);
}

/** Resolve $ref e allOf, com limite de profundidade (contratos reais têm ciclos). */
function schemaOf(doc: any, raw: any, depth = 0, seen = new Set<string>()): Schema {
  if (!raw || typeof raw !== "object" || depth > MAX_DEPTH) return {};
  if (raw.$ref) {
    if (seen.has(raw.$ref)) return {};
    const target = resolveRef(doc, raw.$ref);
    return schemaOf(doc, target, depth + 1, new Set([...seen, raw.$ref]));
  }
  if (Array.isArray(raw.allOf)) {
    const merged: Schema = {};
    for (const part of raw.allOf) {
      const s = schemaOf(doc, part, depth + 1, seen);
      Object.assign(merged, s, {
        properties: { ...(merged.properties || {}), ...(s.properties || {}) },
        required: [...(merged.required || []), ...(s.required || [])],
      });
    }
    return merged;
  }
  const pick = raw.oneOf?.[0] || raw.anyOf?.[0];
  if (pick) return schemaOf(doc, pick, depth + 1, seen);
  const out: Schema = {};
  for (const k of ["type", "format", "enum", "example", "default", "minimum", "maximum", "minLength", "maxLength", "nullable", "required"] as const) {
    if (raw[k] !== undefined) (out as any)[k] = raw[k];
  }
  if (raw.properties) {
    out.properties = {};
    for (const [name, sub] of Object.entries<any>(raw.properties)) out.properties[name] = schemaOf(doc, sub, depth + 1, seen);
    if (!out.type) out.type = "object";
  }
  if (raw.items) {
    out.items = schemaOf(doc, raw.items, depth + 1, seen);
    if (!out.type) out.type = "array";
  }
  return out;
}

export function parseOpenApi(input: string | object): ApiModel {
  const doc: any = typeof input === "string" ? parseSpecText(input) : input;
  if (!doc || typeof doc !== "object" || (!doc.openapi && !doc.swagger) || !doc.paths) {
    throw new Error("Isso não parece um contrato OpenAPI/Swagger (faltam `openapi`/`swagger` e `paths`).");
  }
  const warnings: string[] = [];
  const isV2 = !!doc.swagger;
  const servers: string[] = isV2
    ? doc.host
      ? [`${(doc.schemes && doc.schemes[0]) || "https"}://${doc.host}${doc.basePath && doc.basePath !== "/" ? doc.basePath : ""}`]
      : []
    : (doc.servers || []).map((s: any) => String(s.url || "")).filter(Boolean);

  const globalSecurity = Array.isArray(doc.security) && doc.security.length > 0;
  const endpoints: ApiEndpoint[] = [];

  for (const [path, item] of Object.entries<any>(doc.paths)) {
    if (!item || typeof item !== "object") continue;
    const shared: any[] = item.parameters || [];
    for (const m of METHODS) {
      const op = item[m];
      if (!op) continue;
      const rawParams = [...shared, ...(op.parameters || [])]
        .map((p) => (p?.$ref ? resolveRef(doc, p.$ref) : p))
        .filter((p) => p && ["path", "query", "header"].includes(p.in));
      const params: ApiParam[] = rawParams.map((p) => ({
        name: String(p.name),
        in: p.in,
        required: p.in === "path" ? true : !!p.required,
        schema: schemaOf(doc, p.schema || { type: p.type, format: p.format, enum: p.enum, items: p.items }),
      }));

      let body: ApiEndpoint["body"];
      if (isV2) {
        const bp = rawParams.concat((op.parameters || []).map((p: any) => (p?.$ref ? resolveRef(doc, p.$ref) : p))).find((p: any) => p?.in === "body");
        const raw = [...shared, ...(op.parameters || [])].map((p: any) => (p?.$ref ? resolveRef(doc, p.$ref) : p)).find((p: any) => p?.in === "body") || bp;
        if (raw) body = { required: !!raw.required, contentType: "application/json", schema: schemaOf(doc, raw.schema) };
      } else if (op.requestBody) {
        const rb = op.requestBody.$ref ? resolveRef(doc, op.requestBody.$ref) : op.requestBody;
        const content = rb?.content || {};
        const ct = content["application/json"] ? "application/json" : Object.keys(content)[0];
        if (ct === "application/json") body = { required: !!rb.required, contentType: ct, schema: schemaOf(doc, content[ct]?.schema) };
        else if (ct) warnings.push(`${m.toUpperCase()} ${path}: corpo "${ct}" não é JSON — o teste de corpo foi ignorado.`);
      }

      const responses: Record<string, Schema | null> = {};
      for (const [code, r] of Object.entries<any>(op.responses || {})) {
        const resp = r?.$ref ? resolveRef(doc, r.$ref) : r;
        const sch = isV2 ? resp?.schema : resp?.content?.["application/json"]?.schema;
        responses[code] = sch ? schemaOf(doc, sch) : null;
      }

      const secured = Array.isArray(op.security) ? op.security.length > 0 : globalSecurity;
      endpoints.push({
        method: m.toUpperCase() as ApiEndpoint["method"],
        path,
        operationId: op.operationId,
        summary: op.summary,
        tag: String(op.tags?.[0] || path.split("/").filter(Boolean)[0] || "geral"),
        params,
        body,
        responses,
        secured,
      });
    }
  }
  if (endpoints.length === 0) throw new Error("O contrato não tem nenhum endpoint em `paths`.");
  return {
    title: String(doc.info?.title || "API"),
    version: String(doc.info?.version || ""),
    servers,
    endpoints,
    warnings,
  };
}
