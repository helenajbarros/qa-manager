import type { ApiEndpoint, ApiModel, Schema } from "./api-spec.service";
import type { GeneratedTest } from "./autopilot-generator.service";
import { js } from "./recording-builder.service";

/**
 * Gera testes de API a partir do contrato (função pura):
 *  - caminho feliz: status esperado e formato da resposta (campos obrigatórios e tipos);
 *  - sem autenticação: 401/403;
 *  - parâmetro obrigatório ausente, recurso inexistente (404), corpo sem campo obrigatório, tipo errado.
 *
 * Por padrão NÃO envia POST/PUT/PATCH/DELETE (não altera dados do sistema).
 * Com `allowWrites`, gera também os testes que escrevem — use em homologação.
 */

export type ApiKind = "happy" | "auth" | "required-param" | "notfound" | "required-body" | "wrong-type";

export interface ApiTest {
  key: string;
  title: string;
  kind: ApiKind;
  module: string;
  method: ApiEndpoint["method"];
  /** caminho do contrato, ex.: /pets/{id} */
  path: string;
  /** caminho final (parâmetros de caminho preenchidos) */
  url: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body?: unknown;
  /** statuses aceitos; "4xx" = qualquer erro de cliente; "401/403" = acesso negado */
  expected: number[] | "4xx" | "401/403";
  responseSchema?: Schema;
  secured: boolean;
  mutating: boolean;
}

export interface ApiGenContext {
  /** base da API sem barra final */
  baseUrl: string;
  allowWrites: boolean;
  authHeader: string;
  authPrefix: string;
  /** token como variável do projeto (padrão: perfil "api") */
  tokenVar?: string;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function sampleValue(s: Schema | undefined, name = "valor", depth = 0): unknown {
  if (!s || depth > 5) return "qa-teste";
  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;
  if (s.enum?.length) return s.enum[0];
  const t = s.type || (s.properties ? "object" : s.items ? "array" : "string");
  switch (t) {
    case "integer":
      return typeof s.minimum === "number" ? s.minimum : 1;
    case "number":
      return typeof s.minimum === "number" ? s.minimum : 1.5;
    case "boolean":
      return true;
    case "array":
      return [sampleValue(s.items, name, depth + 1)];
    case "object": {
      const o: Record<string, unknown> = {};
      for (const [k, sub] of Object.entries(s.properties || {})) o[k] = sampleValue(sub, k, depth + 1);
      return o;
    }
    default: {
      switch (s.format) {
        case "email": return "qa.teste@exemplo.com";
        case "uuid": return "3fa85f64-5717-4562-b3fc-2c963f66afa6";
        case "date": return "2025-01-15";
        case "date-time": return "2025-01-15T10:00:00Z";
        case "uri":
        case "url": return "https://exemplo.com";
        default: break;
      }
      let v = /e-?mail/i.test(name) ? "qa.teste@exemplo.com" : "qa-teste";
      if (s.minLength && v.length < s.minLength) v = v.padEnd(s.minLength, "x");
      if (s.maxLength && v.length > s.maxLength) v = v.slice(0, s.maxLength);
      return v;
    }
  }
}

function fillPath(ep: ApiEndpoint, unknownId = false): string {
  return ep.path.replace(/\{([^}]+)\}/g, (_m, name: string) => {
    const p = ep.params.find((x) => x.in === "path" && x.name === name);
    if (unknownId) return p?.schema.type === "string" && p.schema.format !== "uuid" ? "inexistente-qa" : p?.schema.format === "uuid" ? "00000000-0000-0000-0000-000000000000" : "999999999";
    return encodeURIComponent(String(sampleValue(p?.schema, name)));
  });
}

function okCodes(ep: ApiEndpoint): number[] {
  const codes = Object.keys(ep.responses).filter((c) => /^2\d\d$/.test(c)).map(Number);
  return codes.length ? codes : [200, 201, 204];
}

const slugPath = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();

export function generateApiTests(model: ApiModel, ctx: ApiGenContext): { tests: ApiTest[]; skippedWrites: number } {
  const tests: ApiTest[] = [];
  let skippedWrites = 0;
  const authHeaders = (secured: boolean): Record<string, string> =>
    secured ? { [ctx.authHeader]: `${ctx.authPrefix}{{${ctx.tokenVar || "api.senha"}}}` } : {};

  for (const ep of model.endpoints) {
    const mutating = MUTATING.has(ep.method);
    const module = `API · ${ep.tag}`;
    const base = `${ep.method} ${ep.path}`;
    const query: Record<string, string> = {};
    for (const p of ep.params.filter((x) => x.in === "query" && x.required)) query[p.name] = String(sampleValue(p.schema, p.name));
    const extraHeaders: Record<string, string> = {};
    for (const p of ep.params.filter((x) => x.in === "header" && x.required && x.name.toLowerCase() !== ctx.authHeader.toLowerCase())) extraHeaders[p.name] = String(sampleValue(p.schema, p.name));
    const hasPathParam = ep.params.some((p) => p.in === "path");
    const body = ep.body ? sampleValue(ep.body.schema) : undefined;
    const mk = (kind: ApiKind, title: string, extra: Partial<ApiTest>): ApiTest => ({
      key: `ap:api:${ep.method}:${slugPath(ep.path)}:${kind}`,
      title: `${base} — ${title}`,
      kind,
      module,
      method: ep.method,
      path: ep.path,
      url: fillPath(ep),
      query,
      headers: { ...extraHeaders, ...authHeaders(ep.secured) },
      body,
      expected: okCodes(ep),
      secured: ep.secured,
      mutating,
      ...extra,
    });
    const push = (t: ApiTest) => {
      if (t.mutating && !ctx.allowWrites) {
        skippedWrites++;
        return;
      }
      tests.push(t);
    };

    // 1) caminho feliz
    const okSchema = Object.entries(ep.responses).find(([c, s]) => /^2\d\d$/.test(c) && s)?.[1] || undefined;
    push(
      mk("happy", hasPathParam ? "responde como esperado (id de exemplo)" : `responde ${okCodes(ep).join("/")} com o formato esperado`, {
        expected: hasPathParam && !mutating ? [...okCodes(ep), 404] : okCodes(ep),
        responseSchema: okSchema,
      })
    );

    // 2) sem autenticação
    if (ep.secured) push(mk("auth", "exige autenticação (401/403 sem token)", { headers: { ...extraHeaders }, expected: "401/403" }));

    // 3) parâmetro obrigatório ausente (query)
    const reqQuery = ep.params.find((p) => p.in === "query" && p.required);
    if (reqQuery) {
      const q = { ...query };
      delete q[reqQuery.name];
      push(mk("required-param", `rejeita sem o parâmetro obrigatório "${reqQuery.name}"`, { query: q, expected: "4xx" }));
    }

    // 4) recurso inexistente
    if (hasPathParam && !mutating) {
      push(mk("notfound", "responde 404 para recurso inexistente", { url: fillPath(ep, true), expected: [404, 400] }));
    }

    // 5) corpo inválido
    if (ep.body && ep.body.schema.properties) {
      const props = ep.body.schema.properties;
      const required = ep.body.schema.required || [];
      if (required.length) {
        const bad = { ...(body as Record<string, unknown>) };
        delete bad[required[0]];
        push(mk("required-body", `rejeita sem o campo obrigatório "${required[0]}"`, { body: bad, expected: "4xx" }));
      }
      const typed = Object.entries(props).find(([, s]) => s.type === "integer" || s.type === "number" || s.type === "boolean");
      if (typed) {
        const bad = { ...(body as Record<string, unknown>), [typed[0]]: "texto-no-lugar-de-" + typed[1].type };
        push(mk("wrong-type", `rejeita tipo errado em "${typed[0]}"`, { body: bad, expected: "4xx" }));
      }
    }
  }
  return { tests, skippedWrites };
}

// ---------- script para a plataforma (roda com page.request) ----------

const CHECKER = `const __check = (v, s, p) => {
  if (!s || v === undefined) return '';
  if (v === null) return (s.nullable || !s.type) ? '' : p + ' veio nulo';
  if (s.type === 'object') {
    if (typeof v !== 'object' || Array.isArray(v)) return p + ' deveria ser um objeto';
    const m = new Map(Object.entries(v));
    for (const k of (s.required || [])) { if (!m.has(k)) return 'campo obrigatório ausente: ' + p + '.' + k; }
    for (const [k, sub] of Object.entries(s.properties || {})) { if (m.has(k)) { const e = __check(m.get(k), sub, p + '.' + k); if (e) return e; } }
    return '';
  }
  if (s.type === 'array') {
    if (!Array.isArray(v)) return p + ' deveria ser uma lista';
    return (v.length && s.items) ? __check(v.at(0), s.items, p + '[0]') : '';
  }
  if (s.type === 'integer' || s.type === 'number') return typeof v === 'number' ? '' : p + ' deveria ser número';
  if (s.type === 'string') return typeof v === 'string' ? '' : p + ' deveria ser texto';
  if (s.type === 'boolean') return typeof v === 'boolean' ? '' : p + ' deveria ser booleano';
  return '';
};`;

function describeExpected(e: ApiTest["expected"]): string {
  return e === "4xx" ? "erro 4xx (rejeitado)" : e === "401/403" ? "401 ou 403" : e.join(" ou ");
}

export function apiTestToGenerated(t: ApiTest, ctx: ApiGenContext): GeneratedTest {
  const qs = Object.entries(t.query).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const url = `${ctx.baseUrl}${t.url}${qs ? "?" + qs : ""}`;
  const opts: string[] = [`method: ${js(t.method)}`, `headers: ${JSON.stringify(t.headers)}`, "failOnStatusCode: false"];
  if (t.body !== undefined && t.method !== "GET" && t.method !== "HEAD") opts.push(`data: JSON.parse(${js(JSON.stringify(t.body))})`);
  const statusCheck =
    t.expected === "4xx"
      ? `expect(__status >= 400 && __status < 500 ? '' : 'Status ' + __status + ' (esperado: erro 4xx)').toBe('');`
      : t.expected === "401/403"
      ? `expect(__status === 401 || __status === 403 ? '' : 'Status ' + __status + ' (esperado: 401 ou 403)').toBe('');`
      : `expect([${t.expected.join(", ")}].includes(__status) ? '' : 'Status ' + __status + ' (esperado: ${t.expected.join(" ou ")})').toBe('');`;
  const lines = [
    `const __res = await page.request.fetch(${js(url)}, { ${opts.join(", ")} });`,
    "const __status = __res.status();",
    statusCheck,
    `expect(__status >= 500 ? 'Erro de servidor: HTTP ' + __status : '').toBe('');`,
  ];
  if (t.responseSchema && t.kind === "happy") {
    lines.push(CHECKER, "const __body = await __res.json().catch(() => undefined);", `expect(__body === undefined ? '' : __check(__body, JSON.parse(${js(JSON.stringify(t.responseSchema))}), '$')).toBe('');`);
  }
  return {
    key: t.key,
    title: t.title,
    module: t.module,
    type: "FUNCTIONAL",
    priority: t.kind === "happy" || t.kind === "auth" ? "HIGH" : "MEDIUM",
    steps: [
      { action: `Enviar ${t.method} ${t.url}${qs ? "?" + qs : ""}${t.secured && t.kind !== "auth" ? " (com token)" : ""}`, expected: `Resposta: ${describeExpected(t.expected)}` },
      ...(t.responseSchema && t.kind === "happy" ? [{ action: "Conferir o corpo da resposta", expected: "Campos obrigatórios presentes e tipos corretos" }] : []),
    ],
    script: lines.join("\n"),
    tags: ["autopilot", "api", t.method.toLowerCase(), t.kind, ...(t.mutating ? ["escrita"] : [])],
  };
}

// ---------- ciclo de vida encadeado (criar → consultar → alterar → apagar → conferir) ----------

const ID_PICKER = `const __idOf = (o) => { if (!o || typeof o !== 'object') return undefined; const m = new Map(Object.entries(o)); if (m.has('id')) return m.get('id'); if (m.has('uuid')) return m.get('uuid'); if (m.has('_id')) return m.get('_id'); for (const [k, v] of m) { if (/id$/i.test(k) && (typeof v === 'string' || typeof v === 'number')) return v; } const d = m.get('data'); return d && typeof d === 'object' ? __idOf(d) : undefined; };`;

/**
 * Para cada recurso com POST /x e GET /x/{id}, gera UM teste que encadeia as chamadas usando o id devolvido
 * pela criação. Escreve dados: só é gerado com `allowWrites` (homologação).
 */
export interface CycleStep {
  method: string;
  /** Caminho relativo; no item aparece `{id}` no lugar do parâmetro. */
  url: string;
  /** Cabeçalhos (o token aparece como `{{api.senha}}`). */
  headers: Record<string, string>;
  body?: unknown;
}
export interface ApiCycle {
  key: string;
  name: string;
  tag: string;
  title: string;
  create: CycleStep;
  get: CycleStep;
  update?: CycleStep;
  remove?: CycleStep;
}

/** Descobre os ciclos (POST /x + GET /x/{id}, com PUT/PATCH e DELETE opcionais) de forma estruturada. */
export function planApiCycles(model: ApiModel, ctx: ApiGenContext): ApiCycle[] {
  if (!ctx.allowWrites) return [];
  const out: ApiCycle[] = [];
  const auth = (secured: boolean): Record<string, string> => (secured ? { [ctx.authHeader]: `${ctx.authPrefix}{{${ctx.tokenVar || "api.senha"}}}` } : {});
  const byKey = (m: string, p: string) => model.endpoints.find((e) => e.method === m && e.path === p);
  for (const create of model.endpoints.filter((e) => e.method === "POST" && !/\{/.test(e.path) && e.body)) {
    const itemPath = model.endpoints.map((e) => e.path).find((p) => new RegExp(`^${create.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/\\{[^/}]+\\}$`).test(p));
    if (!itemPath) continue;
    const get = byKey("GET", itemPath);
    if (!get) continue;
    const upd = byKey("PUT", itemPath) || byKey("PATCH", itemPath);
    const del = byKey("DELETE", itemPath);
    const body = sampleValue(create.body!.schema);
    const item = itemPath.replace(/\{[^}]+\}/, "{id}");
    const json = { "Content-Type": "application/json" };
    const name = create.path.split("/").filter(Boolean).pop() || "recurso";
    out.push({
      key: `ap:api:cycle:${slugPath(create.path)}`,
      name,
      tag: create.tag,
      title: `API · ciclo de vida de ${name} (criar → consultar${upd ? " → alterar" : ""}${del ? " → apagar → conferir" : ""})`,
      create: { method: "POST", url: create.path, headers: { ...auth(create.secured), ...json }, body },
      get: { method: "GET", url: item, headers: auth(get.secured) },
      ...(upd ? { update: { method: upd.method, url: item, headers: { ...auth(upd.secured), ...json }, body: upd.body ? sampleValue(upd.body.schema) : body } } : {}),
      ...(del ? { remove: { method: "DELETE", url: item, headers: auth(del.secured) } } : {}),
    });
  }
  return out;
}

export function generateApiCycles(model: ApiModel, ctx: ApiGenContext): GeneratedTest[] {
  const out: GeneratedTest[] = [];
  for (const c of planApiCycles(model, ctx)) {
    const upd = c.update;
    const del = c.remove;
    const body = c.create.body;
    const itemPath = c.get.url;
    const create = { path: c.create.url, tag: c.tag };
    const mkUrl = (suffix: string) => `${ctx.baseUrl}${itemPath.replace("{id}", "")}`.replace(/\/$/, "") + suffix;
    const hdr = (st: CycleStep) => JSON.stringify(st.headers);
    const get = c.get;
    const lines: string[] = [
      ID_PICKER,
      `const __c = await page.request.fetch(${js(ctx.baseUrl + create.path)}, { method: 'POST', headers: ${hdr(c.create)}, data: JSON.parse(${js(JSON.stringify(body))}), failOnStatusCode: false });`,
      `expect(__c.status() >= 200 && __c.status() < 300 ? '' : 'Criar devolveu HTTP ' + __c.status()).toBe('');`,
      "const __created = await __c.json().catch(() => undefined);",
      "const __id = __idOf(__created);",
      "expect(__id === undefined ? 'a criação não devolveu um id' : '').toBe('');",
      `const __g = await page.request.fetch(${js(mkUrl("/"))} + __id, { method: 'GET', headers: ${hdr(get)}, failOnStatusCode: false });`,
      `expect(__g.status() === 200 ? '' : 'Consultar o item criado devolveu HTTP ' + __g.status()).toBe('');`,
      "const __got = await __g.json().catch(() => undefined);",
      "expect(String(__idOf(__got)) === String(__id) ? '' : 'o item consultado tem id diferente do criado').toBe('');",
    ];
    if (upd) {
      lines.push(
        `const __u = await page.request.fetch(${js(mkUrl("/"))} + __id, { method: ${js(upd.method)}, headers: ${hdr(upd)}, data: JSON.parse(${js(JSON.stringify(upd.body))}), failOnStatusCode: false });`,
        `expect(__u.status() >= 200 && __u.status() < 300 ? '' : 'Alterar devolveu HTTP ' + __u.status()).toBe('');`
      );
    }
    if (del) {
      lines.push(
        `const __d = await page.request.fetch(${js(mkUrl("/"))} + __id, { method: 'DELETE', headers: ${hdr(del)}, failOnStatusCode: false });`,
        `expect(__d.status() >= 200 && __d.status() < 300 ? '' : 'Apagar devolveu HTTP ' + __d.status()).toBe('');`,
        `const __g2 = await page.request.fetch(${js(mkUrl("/"))} + __id, { method: 'GET', headers: ${hdr(get)}, failOnStatusCode: false });`,
        `expect(__g2.status() === 404 || __g2.status() === 410 ? '' : 'depois de apagar, o item ainda responde HTTP ' + __g2.status()).toBe('');`
      );
    }
    out.push({
      key: c.key,
      title: c.title,
      module: `API · ${create.tag}`,
      type: "FUNCTIONAL",
      priority: "HIGH",
      steps: [
        { action: `POST ${c.create.url} com dados de exemplo`, expected: "2xx e devolve o id do novo item" },
        { action: `GET ${itemPath.replace("{id}", "{id}")} com o id criado`, expected: "200 com o mesmo id" },
        ...(upd ? [{ action: `${upd.method} ${itemPath}`, expected: "2xx" }] : []),
        ...(del ? [{ action: `DELETE ${itemPath}, depois GET de novo`, expected: "2xx e depois 404/410" }] : []),
      ],
      script: lines.join("\n"),
      tags: ["autopilot", "api", "ciclo", "escrita"],
    });
  }
  return out;
}
