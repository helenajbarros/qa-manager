import type { ApiModel, Schema } from "../api-spec.service";
import type { ApiTest, ApiCycle, CycleStep } from "../api-generator.service";
import { ExportOptions, envNames } from "./options";
import { camel, pascal, snake } from "./plan";
import { qualityFiles, QUALITY_DEV_DEPS, qualityScripts } from "./ts-common";

export type ApiFormat = "playwright" | "postman" | "pytest" | "restassured";

export const API_FORMATS: { id: ApiFormat; label: string; language: string }[] = [
  { id: "playwright", label: "Playwright (APIRequestContext)", language: "TypeScript" },
  { id: "postman", label: "Postman / Newman", language: "JSON" },
  { id: "pytest", label: "pytest + requests", language: "Python" },
  { id: "restassured", label: "REST Assured + JUnit 5", language: "Java" },
];

export interface ApiExportInput {
  projectName: string;
  model: ApiModel;
  baseUrl: string;
  tests: ApiTest[];
  authHeader: string;
  /** Ciclos de vida encadeados (só quando a plataforma permite escrever dados). */
  cycles?: ApiCycle[];
}

const TOKEN = /\{\{\s*api\.senha\s*\}\}/;
const q = (s: string) => JSON.stringify(s);
const slugName = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "api";

function groups(tests: ApiTest[]): Map<string, ApiTest[]> {
  const m = new Map<string, ApiTest[]>();
  for (const t of tests) m.set(t.module.replace(/^API · /, ""), [...(m.get(t.module.replace(/^API · /, "")) || []), t]);
  return m;
}

function expectedText(t: ApiTest): string {
  return t.expected === "4xx" ? "4xx" : t.expected === "401/403" ? "401/403" : t.expected.join("/");
}

/** "Bearer {{api.senha}}" → expressão com a variável do idioma alvo. */
function headerExpr(value: string, tokenExpr: string, join: (a: string, b: string) => string): string {
  const m = value.match(/^(.*)\{\{\s*api\.senha\s*\}\}(.*)$/);
  if (!m) return q(value);
  let expr = tokenExpr;
  if (m[1]) expr = join(q(m[1]), expr);
  if (m[2]) expr = join(expr, q(m[2]));
  return expr;
}

// ---------------- Playwright ----------------

function playwrightApi(input: ApiExportInput, o: ExportOptions): Map<string, string> {
  const e = envNames(o);
  const f = new Map<string, string>();
  const tokenKey = e.pass("api");
  f.set(
    "src/config/env.ts",
    `import 'dotenv/config';

export const API_URL = (process.env.API_URL || ${q(input.baseUrl)}).replace(/\\/+$/, '');

/** Token of the API profile (${tokenKey}); empty when not set. */
export const token = (): string => process.env.${tokenKey} || '';
`
  );
  f.set(
    "src/helpers/schema.ts",
    `export interface Schema {
  type?: string;
  nullable?: boolean;
  required?: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
}

/** Returns '' when the value matches the (simplified) JSON schema, else a message. */
export function checkSchema(value: unknown, schema: Schema | undefined, path = '$'): string {
  if (!schema || value === undefined) return '';
  if (value === null) return schema.nullable || !schema.type ? '' : \`\${path} is null\`;
  if (schema.type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) return \`\${path} should be an object\`;
    const obj = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!(key in obj)) return \`missing required field: \${path}.\${key}\`;
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in obj) {
        const error = checkSchema(obj[key], sub, \`\${path}.\${key}\`);
        if (error) return error;
      }
    }
    return '';
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return \`\${path} should be a list\`;
    return value.length && schema.items ? checkSchema(value[0], schema.items, \`\${path}[0]\`) : '';
  }
  if (schema.type === 'integer' || schema.type === 'number') return typeof value === 'number' ? '' : \`\${path} should be a number\`;
  if (schema.type === 'string') return typeof value === 'string' ? '' : \`\${path} should be a string\`;
  if (schema.type === 'boolean') return typeof value === 'boolean' ? '' : \`\${path} should be a boolean\`;
  return '';
}
`
  );
  for (const [tag, list] of groups(input.tests)) {
    const file = slugName(tag);
    const blocks = list.map((t) => {
      const headers = Object.entries(t.headers).map(([k, v]) => `${q(k)}: ${headerExpr(v, "token()", (a, b) => `${a} + ${b}`)}`);
      const opts = [`method: ${q(t.method)}`, ...(headers.length ? [`headers: { ${headers.join(", ")} }`] : []), ...(Object.keys(t.query).length ? [`params: ${JSON.stringify(t.query)}`] : []), ...(t.body !== undefined && !["GET", "HEAD"].includes(t.method) ? [`data: ${JSON.stringify(t.body)}`] : [])];
      const status =
        t.expected === "4xx"
          ? "expect(res.status()).toBeGreaterThanOrEqual(400);\n    expect(res.status()).toBeLessThan(500);"
          : t.expected === "401/403"
          ? "expect([401, 403]).toContain(res.status());"
          : t.expected.length === 1
          ? `expect(res.status()).toBe(${t.expected[0]});`
          : `expect([${t.expected.join(", ")}]).toContain(res.status());`;
      const schema = t.responseSchema && t.kind === "happy" ? `\n    const body = await res.json().catch(() => undefined);\n    expect(checkSchema(body, ${JSON.stringify(t.responseSchema)}), 'response schema').toBe('');` : "";
      return `  test(${q(t.title)}, async ({ request }) => {\n    const res = await request.fetch(API_URL + ${q(t.url)}, { ${opts.join(", ")} });\n    ${status}${schema}\n  });`;
    });
    const code = blocks.join("\n\n");
    f.set(
      `tests/${file}.api.spec.ts`,
      `import { test, expect } from '@playwright/test';\nimport { API_URL${/token\(\)/.test(code) ? ", token" : ""} } from '../src/config/env';\n${/checkSchema\(/.test(code) ? "import { checkSchema } from '../src/helpers/schema';\n" : ""}\ntest.describe(${q("API · " + tag)}, () => {\n${code}\n});\n`
    );
  }
  f.set(
    "playwright.config.ts",
    `import { defineConfig } from '@playwright/test';
import 'dotenv/config';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
});
`
  );
  f.set(
    "package.json",
    JSON.stringify(
      {
        name: `${slugName(input.projectName)}-api-tests`,
        version: "1.0.0",
        private: true,
        scripts: { test: "playwright test", report: "playwright show-report", ...(o.quality ? qualityScripts() : {}) },
        devDependencies: { "@playwright/test": "^1.48.0", "@types/node": "^20.14.0", dotenv: "^16.4.5", typescript: "^5.5.0", ...(o.quality ? QUALITY_DEV_DEPS : {}) },
      },
      null,
      2
    ) + "\n"
  );
  f.set("tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2022", module: "commonjs", lib: ["ES2022", "DOM"], strict: o.quality, esModuleInterop: true, skipLibCheck: true, noEmit: true, types: ["node"] }, include: ["src", "tests", "playwright.config.ts"] }, null, 2) + "\n");
  for (const [k, v] of qualityFiles({ opts: o } as any, ["node_modules", "playwright-report", "test-results"])) f.set(k, v);
  f.set(".gitignore", "node_modules/\n.env\ntest-results/\nplaywright-report/\n");
  return f;
}

// ---------------- Postman ----------------

function postman(input: ApiExportInput, o: ExportOptions): Map<string, string> {
  const f = new Map<string, string>();
  const folders = [...groups(input.tests)].map(([tag, list]) => ({
    name: tag,
    item: list.map((t) => {
      const headers = Object.entries(t.headers).map(([key, value]) => ({ key, value: value.replace(TOKEN, "{{api_token}}") }));
      const hasBody = t.body !== undefined && !["GET", "HEAD"].includes(t.method);
      if (hasBody) headers.push({ key: "Content-Type", value: "application/json" });
      const checks: string[] = [];
      if (t.expected === "4xx") checks.push(`pm.test("Status is 4xx", function () { pm.expect(pm.response.code).to.be.within(400, 499); });`);
      else if (t.expected === "401/403") checks.push(`pm.test("Status is 401 or 403", function () { pm.expect([401, 403]).to.include(pm.response.code); });`);
      else checks.push(`pm.test("Status is ${t.expected.join(" or ")}", function () { pm.expect(${JSON.stringify(t.expected)}).to.include(pm.response.code); });`);
      checks.push(`pm.test("No server error", function () { pm.expect(pm.response.code).to.be.below(500); });`);
      if (t.responseSchema && t.kind === "happy") {
        checks.push(`if (pm.response.code >= 200 && pm.response.code < 300) { pm.test("Response matches schema", function () { pm.response.to.have.jsonSchema(${JSON.stringify(javaSchema(t.responseSchema))}); }); }`);
      }
      return {
        name: t.title,
        request: {
          method: t.method,
          header: headers,
          url: {
            raw: `{{baseUrl}}${t.url}${Object.keys(t.query).length ? "?" + new URLSearchParams(t.query).toString() : ""}`,
            host: ["{{baseUrl}}"],
            path: t.url.split("/").filter(Boolean),
            query: Object.entries(t.query).map(([key, value]) => ({ key, value })),
          },
          ...(hasBody ? { body: { mode: "raw", raw: JSON.stringify(t.body, null, 2), options: { raw: { language: "json" } } } } : {}),
        },
        event: [{ listen: "test", script: { type: "text/javascript", exec: checks } }],
      };
    }),
  }));
  f.set(
    `${slugName(input.projectName)}.postman_collection.json`,
    JSON.stringify({ info: { name: `${input.projectName} — API`, schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" }, item: folders }, null, 2) + "\n"
  );
  f.set(
    `${slugName(input.projectName)}.postman_environment.json`,
    JSON.stringify({ name: `${input.projectName} — env`, values: [{ key: "baseUrl", value: input.baseUrl, enabled: true }, { key: "api_token", value: "", type: "secret", enabled: true }], _postman_variable_scope: "environment" }, null, 2) + "\n"
  );
  f.set(
    "package.json",
    JSON.stringify({ name: `${slugName(input.projectName)}-postman`, private: true, version: "1.0.0", scripts: { test: `newman run ${slugName(input.projectName)}.postman_collection.json -e ${slugName(input.projectName)}.postman_environment.json --env-var api_token=$API_TOKEN` }, devDependencies: { newman: "^6.2.0" } }, null, 2) + "\n"
  );
  f.set(".gitignore", "node_modules/\n.env\n");
  void o;
  return f;
}

/** Valor JS → literal Python (true→True, null→None; textos intactos). */
function pyLiteral(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(pyLiteral).join(", ")}]`;
  return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${JSON.stringify(k)}: ${pyLiteral(x)}`).join(", ")}}`;
}

// ---------------- pytest + requests ----------------

function pytestApi(input: ApiExportInput, o: ExportOptions): Map<string, string> {
  const e = envNames(o);
  const f = new Map<string, string>();
  const tokenKey = e.pass("api");
  f.set(
    "support/env.py",
    `import os

from dotenv import load_dotenv

load_dotenv()

API_URL = os.getenv("API_URL", ${q(input.baseUrl)}).rstrip("/")


def token() -> str:
    """Token of the API profile (${tokenKey}); empty when not set."""
    return os.getenv(${q(tokenKey)}, "")
`
  );
  f.set("support/__init__.py", "");
  f.set(
    "conftest.py",
    `import pytest
import requests

from support.env import API_URL


class Api:
    def __init__(self) -> None:
        self.session = requests.Session()

    def call(self, method: str, path: str, **kwargs) -> requests.Response:
        return self.session.request(method, API_URL + path, timeout=30, **kwargs)


@pytest.fixture(scope="session")
def api() -> Api:
    return Api()
`
  );
  for (const [tag, list] of groups(input.tests)) {
    const used = new Set<string>();
    const fns = list.map((t) => {
      let name = ("test_" + snake(t.title)).slice(0, 90).replace(/_+$/, "");
      for (let i = 2; used.has(name); i++) name = `${name}_${i}`;
      used.add(name);
      const headers = Object.entries(t.headers).map(([k, v]) => `${q(k)}: ${headerExpr(v, "token()", (a, b) => `${a} + ${b}`)}`);
      const kwargs = [`headers={${headers.join(", ")}}`, ...(Object.keys(t.query).length ? [`params=${pyLiteral(t.query)}`] : []), ...(t.body !== undefined && !["GET", "HEAD"].includes(t.method) ? [`json=${pyLiteral(t.body)}`] : [])];
      const status =
        t.expected === "4xx" ? "assert 400 <= res.status_code < 500" : t.expected === "401/403" ? "assert res.status_code in (401, 403)" : t.expected.length === 1 ? `assert res.status_code == ${t.expected[0]}` : `assert res.status_code in (${t.expected.join(", ")})`;
      const schema = t.responseSchema && t.kind === "happy" ? `\n    if res.status_code < 300 and res.content:\n        validate(res.json(), ${pySchema(t.responseSchema)})` : "";
      return `def ${name}(api: Api) -> None:\n    """${t.title.replace(/["\\]/g, "'")}"""\n    res = api.call(${q(t.method)}, ${q(t.url)}, ${kwargs.join(", ")})\n    ${status}${schema}`;
    });
    const code = fns.join("\n\n\n");
    f.set(`tests/test_${slugName(tag)}.py`, `${/validate\(/.test(code) ? "from jsonschema import validate\n\n" : ""}from conftest import Api\n${/token\(\)/.test(code) ? "from support.env import token\n" : ""}\n\n${code}\n`.replace(/^\n+/, ""));
  }
  f.set("pytest.ini", "[pytest]\npythonpath = .\ntestpaths = tests\n");
  f.set("requirements.txt", "pytest>=8.0\nrequests>=2.32\njsonschema>=4.22\npython-dotenv>=1.0\n");
  f.set(".gitignore", ".env\n__pycache__/\n.venv/\n.pytest_cache/\n");
  return f;
}

function pySchema(s: Schema): string {
  const clean = (x: Schema): any => {
    const out: any = {};
    if (x.type) out.type = x.nullable ? [x.type, "null"] : x.type;
    if (x.required?.length) out.required = x.required;
    if (x.properties) out.properties = Object.fromEntries(Object.entries(x.properties).map(([k, v]) => [k, clean(v)]));
    if (x.items) out.items = clean(x.items);
    return out;
  };
  return pyLiteral(clean(s));
}

// ---------------- REST Assured ----------------

function javaStr(s: string): string {
  return JSON.stringify(s).replace(/\$/g, "$");
}

function restAssured(input: ApiExportInput, o: ExportOptions): Map<string, string> {
  const e = envNames(o);
  const f = new Map<string, string>();
  const pkg = "api.tests";
  const tokenKey = e.pass("api");
  f.set(
    "pom.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>api.tests</groupId>
  <artifactId>${slugName(input.projectName).replace(/_/g, "-")}-api-tests</artifactId>
  <version>1.0.0</version>
  <properties>
    <maven.compiler.source>17</maven.compiler.source>
    <maven.compiler.target>17</maven.compiler.target>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency><groupId>io.rest-assured</groupId><artifactId>rest-assured</artifactId><version>5.5.0</version><scope>test</scope></dependency>
    <dependency><groupId>io.rest-assured</groupId><artifactId>json-schema-validator</artifactId><version>5.5.0</version><scope>test</scope></dependency>
    <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.11.0</version><scope>test</scope></dependency>
    <dependency><groupId>org.hamcrest</groupId><artifactId>hamcrest</artifactId><version>2.2</version><scope>test</scope></dependency>
    <dependency><groupId>io.github.cdimascio</groupId><artifactId>dotenv-java</artifactId><version>3.0.0</version><scope>test</scope></dependency>
  </dependencies>
  <build>
    <plugins>
      <plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-surefire-plugin</artifactId><version>3.5.0</version></plugin>
    </plugins>
  </build>
</project>
`
  );
  f.set(
    "src/test/java/api/tests/Config.java",
    `package ${pkg};

import io.github.cdimascio.dotenv.Dotenv;

/** Reads settings from the environment or the .env file. */
public final class Config {
    private static final Dotenv ENV = Dotenv.configure().ignoreIfMissing().load();

    private Config() {}

    public static String apiUrl() {
        String url = ENV.get("API_URL", ${javaStr(input.baseUrl)});
        return url.replaceAll("/+$", "");
    }

    /** Token of the API profile (${tokenKey}); empty when not set. */
    public static String token() {
        return ENV.get(${javaStr(tokenKey)}, "");
    }
}
`
  );
  for (const [tag, list] of groups(input.tests)) {
    const cls = pascal(slugName(tag)) + "ApiTest";
    const used = new Set<string>();
    const methods = list.map((t) => {
      let name = camel(`${t.method} ${t.kind} ${t.path}`);
      for (let i = 2; used.has(name); i++) name = `${camel(`${t.method} ${t.kind} ${t.path}`)}${i}`;
      used.add(name);
      const headers = Object.entries(t.headers).map(([k, v]) => `.header(${javaStr(k)}, ${headerExpr(v, "Config.token()", (a, b) => `${a} + ${b}`)})`);
      const queries = Object.entries(t.query).map(([k, v]) => `.queryParam(${javaStr(k)}, ${javaStr(v)})`);
      const body = t.body !== undefined && !["GET", "HEAD"].includes(t.method) ? [`.contentType("application/json")`, `.body(${javaStr(JSON.stringify(t.body))})`] : [];
      const status =
        t.expected === "4xx" ? "statusCode(allOf(greaterThanOrEqualTo(400), lessThan(500)))" : t.expected === "401/403" ? "statusCode(anyOf(is(401), is(403)))" : t.expected.length === 1 ? `statusCode(${t.expected[0]})` : `statusCode(anyOf(${t.expected.map((c) => `is(${c})`).join(", ")}))`;
      const schema = t.responseSchema && t.kind === "happy" ? [`.body(matchesJsonSchema(${javaStr(JSON.stringify(javaSchema(t.responseSchema)))}))`] : [];
      const chain = ["given()", ...headers, ...queries, ...body].map((x, i) => (i === 0 ? "        " : "            ") + x).join("\n");
      const then = [`.then()`, `.${status}`, ...schema].map((x) => "            " + x).join("\n");
      return `    @Test\n    @DisplayName(${javaStr(t.title)})\n    void ${name}() {\n${chain}\n            .when()\n            .request(${javaStr(t.method)}, ${javaStr(t.url)})\n${then};\n    }`;
    });
    f.set(
      `src/test/java/api/tests/${cls}.java`,
      `package ${pkg};

import static io.restassured.RestAssured.given;
import static io.restassured.module.jsv.JsonSchemaValidator.matchesJsonSchema;
import static org.hamcrest.Matchers.*;

import io.restassured.RestAssured;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class ${cls} {
    @BeforeAll
    static void setUp() {
        RestAssured.baseURI = Config.apiUrl();
    }

${methods.join("\n\n")}
}
`
    );
  }
  f.set(".gitignore", "target/\n.env\n");
  return f;
}

function javaSchema(s: Schema): any {
  const out: any = {};
  if (s.type) out.type = s.nullable ? [s.type, "null"] : s.type;
  if (s.required?.length) out.required = s.required;
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, javaSchema(v)]));
  if (s.items) out.items = javaSchema(s.items);
  return out;
}


// ---------------- ciclos de vida encadeados ----------------

interface CycleMsgs { create: string; noId: string; get: string; sameId: string; update: string; remove: string; gone: string }

function cycleMsgs(o: ExportOptions): CycleMsgs {
  return o.language === "en"
    ? { create: "Create returned HTTP ", noId: "the creation did not return an id", get: "Fetching the created item returned HTTP ", sameId: "the fetched item has a different id than the created one", update: "Update returned HTTP ", remove: "Delete returned HTTP ", gone: "after deleting, the item still answers HTTP " }
    : { create: "Criar devolveu HTTP ", noId: "a criação não devolveu um id", get: "Consultar o item criado devolveu HTTP ", sameId: "o item consultado tem id diferente do criado", update: "Alterar devolveu HTTP ", remove: "Apagar devolveu HTTP ", gone: "depois de apagar, o item ainda responde HTTP " };
}

/** "/x/{id}" → ["/x/", ""]: o id entra entre as duas partes. */
function splitId(url: string): [string, string] {
  const i = url.indexOf("{id}");
  return i < 0 ? [url, ""] : [url.slice(0, i), url.slice(i + 4)];
}

function cyclesPlaywright(cycles: ApiCycle[], m: CycleMsgs): Map<string, string> {
  const f = new Map<string, string>();
  f.set(
    "src/helpers/cycle.ts",
    `/** Finds the id of a created item in a response body (id, uuid, _id, *Id, data.id). */
export function idOf(o: unknown): string | number | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const obj = o as Record<string, unknown>;
  for (const key of ['id', 'uuid', '_id']) {
    const v = obj[key];
    if (typeof v === 'string' || typeof v === 'number') return v;
  }
  for (const [key, v] of Object.entries(obj)) {
    if (/id$/i.test(key) && (typeof v === 'string' || typeof v === 'number')) return v;
  }
  return obj.data && typeof obj.data === 'object' ? idOf(obj.data) : undefined;
}
`
  );
  const opts = (st: CycleStep) => {
    const headers = Object.entries(st.headers).map(([k, v]) => `${q(k)}: ${headerExpr(v, "token()", (a, b) => `${a} + ${b}`)}`);
    return `{ method: ${q(st.method)}, headers: { ${headers.join(", ")} }${st.body !== undefined ? `, data: ${JSON.stringify(st.body)}` : ""} }`;
  };
  const ok = (v: string) => `${v}.status() >= 200 && ${v}.status() < 300`;
  const tests = cycles.map((c) => {
    const [pre, post] = splitId(c.get.url);
    const item = `API_URL + ${q(pre)} + id${post ? ` + ${q(post)}` : ""}`;
    const lines = [
      `    const created = await request.fetch(API_URL + ${q(c.create.url)}, ${opts(c.create)});`,
      `    expect(${ok("created")} ? '' : ${q(m.create)} + created.status()).toBe('');`,
      `    const id = idOf(await created.json().catch(() => undefined));`,
      `    expect(id === undefined ? ${q(m.noId)} : '').toBe('');`,
      `    const fetched = await request.fetch(${item}, ${opts(c.get)});`,
      `    expect(fetched.status() === 200 ? '' : ${q(m.get)} + fetched.status()).toBe('');`,
      `    expect(String(idOf(await fetched.json().catch(() => undefined))) === String(id) ? '' : ${q(m.sameId)}).toBe('');`,
    ];
    if (c.update) lines.push(`    const updated = await request.fetch(${item}, ${opts(c.update)});`, `    expect(${ok("updated")} ? '' : ${q(m.update)} + updated.status()).toBe('');`);
    if (c.remove)
      lines.push(
        `    const removed = await request.fetch(${item}, ${opts(c.remove)});`,
        `    expect(${ok("removed")} ? '' : ${q(m.remove)} + removed.status()).toBe('');`,
        `    const gone = await request.fetch(${item}, ${opts(c.get)});`,
        `    expect(gone.status() === 404 || gone.status() === 410 ? '' : ${q(m.gone)} + gone.status()).toBe('');`
      );
    return `  test(${q(c.title)}, async ({ request }) => {\n${lines.join("\n")}\n  });`;
  });
  f.set(
    "tests/ciclos.api.spec.ts",
    `import { test, expect } from '@playwright/test';\nimport { API_URL, token } from '../src/config/env';\nimport { idOf } from '../src/helpers/cycle';\n\ntest.describe(${q("API · ciclos de vida")}, () => {\n${tests.join("\n\n")}\n});\n`
  );
  return f;
}

function cyclesPostman(cycles: ApiCycle[], m: CycleMsgs): any[] {
  const idFn = `const idOf = (o) => { if (!o || typeof o !== 'object') return undefined; for (const k of ['id', 'uuid', '_id']) { if (typeof o[k] === 'string' || typeof o[k] === 'number') return o[k]; } for (const k of Object.keys(o)) { if (/id$/i.test(k) && (typeof o[k] === 'string' || typeof o[k] === 'number')) return o[k]; } return o.data && typeof o.data === 'object' ? idOf(o.data) : undefined; };`;
  const parsed = `let json; try { json = pm.response.json(); } catch (e) { json = undefined; }`;
  return cycles.map((c, ci) => {
    const v = `cycle_id_${ci + 1}`;
    const mk = (name: string, st: CycleStep, exec: string[]) => {
      const headers = Object.entries(st.headers).map(([key, value]) => ({ key, value: value.replace(TOKEN, "{{api_token}}") }));
      const path = st.url.replace("{id}", `{{${v}}}`);
      return {
        name,
        request: {
          method: st.method,
          header: headers,
          url: { raw: `{{baseUrl}}${path}`, host: ["{{baseUrl}}"], path: path.split("/").filter(Boolean) },
          ...(st.body !== undefined ? { body: { mode: "raw", raw: JSON.stringify(st.body, null, 2), options: { raw: { language: "json" } } } } : {}),
        },
        event: [{ listen: "test", script: { type: "text/javascript", exec } }],
      };
    };
    const is2xx = (msg: string) => `pm.test(${q(msg.trim())}, function () { pm.expect(pm.response.code, ${q(msg)} + pm.response.code).to.be.within(200, 299); });`;
    const items = [
      mk("1. POST — create", c.create, [
        idFn,
        is2xx(m.create),
        parsed,
        `const id = idOf(json);`,
        `pm.test(${q(m.noId)}, function () { pm.expect(id, ${q(m.noId)}).to.not.equal(undefined); });`,
        `pm.collectionVariables.set(${q(v)}, String(id));`,
      ]),
      mk("2. GET — fetch", c.get, [
        idFn,
        `pm.test(${q(m.get.trim())}, function () { pm.expect(pm.response.code, ${q(m.get)} + pm.response.code).to.equal(200); });`,
        parsed,
        `pm.test(${q(m.sameId)}, function () { pm.expect(String(idOf(json))).to.equal(pm.collectionVariables.get(${q(v)})); });`,
      ]),
      ...(c.update ? [mk(`3. ${c.update.method} — update`, c.update, [is2xx(m.update)])] : []),
      ...(c.remove
        ? [
            mk("4. DELETE — remove", c.remove, [is2xx(m.remove)]),
            mk("5. GET — confirm gone", c.get, [`pm.test(${q(m.gone.trim())}, function () { pm.expect([404, 410], ${q(m.gone)} + pm.response.code).to.include(pm.response.code); });`]),
          ]
        : []),
    ];
    return { name: c.title, item: items };
  });
}

function cyclesPytest(cycles: ApiCycle[], m: CycleMsgs): Map<string, string> {
  const f = new Map<string, string>();
  f.set(
    "support/cycle.py",
    `def id_of(o):
    """Finds the id of a created item (id, uuid, _id, *Id, data.id)."""
    if not isinstance(o, dict):
        return None
    for key in ("id", "uuid", "_id"):
        if isinstance(o.get(key), (str, int)) and not isinstance(o.get(key), bool):
            return o[key]
    for key, value in o.items():
        if key.lower().endswith("id") and isinstance(value, (str, int)) and not isinstance(value, bool):
            return value
    return id_of(o.get("data")) if isinstance(o.get("data"), dict) else None


def json_of(res):
    try:
        return res.json()
    except ValueError:
        return None
`
  );
  const used = new Set<string>();
  const fns = cycles.map((c) => {
    let name = ("test_ciclo_" + snake(c.name)).slice(0, 80).replace(/_+$/, "");
    for (let i = 2; used.has(name); i++) name = `${name}_${i}`;
    used.add(name);
    const [pre, post] = splitId(c.get.url);
    const item = `${q(pre)} + str(id_)${post ? ` + ${q(post)}` : ""}`;
    const call = (st: CycleStep, url: string) => {
      const headers = Object.entries(st.headers).map(([k, v]) => `${q(k)}: ${headerExpr(v, "token()", (a, b) => `${a} + ${b}`)}`);
      return `api.call(${q(st.method)}, ${url}, headers={${headers.join(", ")}}${st.body !== undefined ? `, json=${pyLiteral(st.body)}` : ""})`;
    };
    const lines = [
      `    created = ${call(c.create, q(c.create.url))}`,
      `    assert 200 <= created.status_code < 300, ${q(m.create)} + str(created.status_code)`,
      `    id_ = id_of(json_of(created))`,
      `    assert id_ is not None, ${q(m.noId)}`,
      `    fetched = ${call(c.get, item)}`,
      `    assert fetched.status_code == 200, ${q(m.get)} + str(fetched.status_code)`,
      `    assert str(id_of(json_of(fetched))) == str(id_), ${q(m.sameId)}`,
    ];
    if (c.update) lines.push(`    updated = ${call(c.update, item)}`, `    assert 200 <= updated.status_code < 300, ${q(m.update)} + str(updated.status_code)`);
    if (c.remove)
      lines.push(
        `    removed = ${call(c.remove, item)}`,
        `    assert 200 <= removed.status_code < 300, ${q(m.remove)} + str(removed.status_code)`,
        `    gone = ${call(c.get, item)}`,
        `    assert gone.status_code in (404, 410), ${q(m.gone)} + str(gone.status_code)`
      );
    return `def ${name}(api: Api) -> None:\n    """${c.title.replace(/["\\]/g, "'")}"""\n${lines.join("\n")}`;
  });
  f.set("tests/test_ciclos.py", `from conftest import Api\nfrom support.cycle import id_of, json_of\nfrom support.env import token\n\n\n${fns.join("\n\n\n")}\n`);
  return f;
}

function cyclesJava(cycles: ApiCycle[], m: CycleMsgs): Map<string, string> {
  const f = new Map<string, string>();
  f.set(
    "src/test/java/api/tests/Cycle.java",
    `package api.tests;

import io.restassured.response.Response;
import java.util.Map;

/** Finds the id of a created item in a response body (id, uuid, _id, *Id, data.id). */
final class Cycle {
    private Cycle() {}

    static Object idOf(Response response) {
        try {
            return find(response.jsonPath().get("$"));
        } catch (RuntimeException e) {
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    private static Object find(Object body) {
        if (!(body instanceof Map)) return null;
        Map<String, Object> map = (Map<String, Object>) body;
        for (String key : new String[] {"id", "uuid", "_id"}) {
            if (isId(map.get(key))) return map.get(key);
        }
        for (Map.Entry<String, Object> entry : map.entrySet()) {
            if (entry.getKey().toLowerCase().endsWith("id") && isId(entry.getValue())) return entry.getValue();
        }
        return find(map.get("data"));
    }

    private static boolean isId(Object value) {
        return value instanceof String || (value instanceof Number);
    }
}
`
  );
  const used = new Set<string>();
  const methods = cycles.map((c) => {
    let name = camel("ciclo " + c.name);
    for (let i = 2; used.has(name); i++) name = `${camel("ciclo " + c.name)}${i}`;
    used.add(name);
    const [pre, post] = splitId(c.get.url);
    const item = `${javaStr(pre)} + id${post ? ` + ${javaStr(post)}` : ""}`;
    const call = (v: string, st: CycleStep, url: string) => {
      const headers = Object.entries(st.headers).filter(([k]) => k.toLowerCase() !== "content-type").map(([k, val]) => `            .header(${javaStr(k)}, ${headerExpr(val, "Config.token()", (a, b) => `${a} + ${b}`)})`);
      const body = st.body !== undefined ? [`            .contentType("application/json")`, `            .body(${javaStr(JSON.stringify(st.body))})`] : [];
      return `        Response ${v} = given()\n${[...headers, ...body].join("\n")}${headers.length + body.length ? "\n" : ""}            .when()\n            .request(${javaStr(st.method)}, ${url});`;
    };
    const ok = (v: string, msg: string) => `        assertTrue(${v}.statusCode() >= 200 && ${v}.statusCode() < 300, ${javaStr(msg)} + ${v}.statusCode());`;
    const lines = [
      call("created", c.create, javaStr(c.create.url)),
      ok("created", m.create),
      `        Object id = Cycle.idOf(created);`,
      `        assertNotNull(id, ${javaStr(m.noId)});`,
      call("fetched", c.get, item),
      `        assertEquals(200, fetched.statusCode(), ${javaStr(m.get)} + fetched.statusCode());`,
      `        assertEquals(String.valueOf(id), String.valueOf(Cycle.idOf(fetched)), ${javaStr(m.sameId)});`,
    ];
    if (c.update) lines.push(call("updated", c.update, item), ok("updated", m.update));
    if (c.remove)
      lines.push(
        call("removed", c.remove, item),
        ok("removed", m.remove),
        call("gone", c.get, item),
        `        assertTrue(gone.statusCode() == 404 || gone.statusCode() == 410, ${javaStr(m.gone)} + gone.statusCode());`
      );
    return `    @Test\n    @DisplayName(${javaStr(c.title)})\n    void ${name}() {\n${lines.join("\n")}\n    }`;
  });
  f.set(
    "src/test/java/api/tests/LifecycleApiTest.java",
    `package api.tests;

import static io.restassured.RestAssured.given;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.restassured.RestAssured;
import io.restassured.response.Response;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class LifecycleApiTest {
    @BeforeAll
    static void setUp() {
        RestAssured.baseURI = Config.apiUrl();
    }

${methods.join("\n\n")}
}
`
  );
  return f;
}

// ---------------- README + entrada ----------------

export function buildApiFiles(input: ApiExportInput, format: ApiFormat, o: ExportOptions): { files: Map<string, string>; warnings: string[] } {
  const e = envNames(o);
  const en = o.language === "en";
  const files =
    format === "postman" ? postman(input, o) : format === "pytest" ? pytestApi(input, o) : format === "restassured" ? restAssured(input, o) : playwrightApi(input, o);
  const cycles = input.cycles ?? [];
  if (cycles.length) {
    const m = cycleMsgs(o);
    if (format === "postman") {
      const col = [...files.keys()].find((k) => k.endsWith(".postman_collection.json"))!;
      const parsed = JSON.parse(files.get(col)!);
      parsed.item.push({ name: en ? "Lifecycle (chained)" : "Ciclos de vida (encadeados)", item: cyclesPostman(cycles, m) });
      files.set(col, JSON.stringify(parsed, null, 2) + "\n");
    } else {
      const extra = format === "pytest" ? cyclesPytest(cycles, m) : format === "restassured" ? cyclesJava(cycles, m) : cyclesPlaywright(cycles, m);
      for (const [k, v] of extra) files.set(k, v);
    }
  }
  const run: Record<ApiFormat, string> = {
    playwright: "`npm install` → `cp .env.example .env` → `npm test` → `npm run report`",
    postman: en ? "Import the collection and environment into Postman, set `api_token`, and run — or `npm install` then `API_TOKEN=... npm test` (Newman)." : "Importe a coleção e o ambiente no Postman, preencha `api_token` e rode — ou `npm install` e `API_TOKEN=... npm test` (Newman).",
    pytest: "`python -m venv .venv` → activate → `pip install -r requirements.txt` → `cp .env.example .env` → `pytest`",
    restassured: "JDK 17+ and Maven: `mvn test` (set the variables in `.env` or the environment)",
  };
  const counts = { total: input.tests.length + cycles.length, happy: input.tests.filter((t) => t.kind === "happy").length };
  const warnings: string[] = [];
  if (format === "restassured") warnings.push(en ? "REST Assured project was generated but not compiled in the generator environment — run `mvn test` once to confirm." : "O projeto REST Assured foi gerado mas não foi compilado no ambiente do gerador — rode `mvn test` uma vez para confirmar.");
  files.set(
    "README.md",
    `# ${input.projectName} — ${en ? "API tests" : "testes de API"}

${en ? `Generated by **QA Autopilot** from the OpenAPI contract "${input.model.title}" (${counts.total} tests, ${counts.happy} happy-path).` : `Gerado pelo **QA Autopilot** a partir do contrato OpenAPI "${input.model.title}" (${counts.total} testes, ${counts.happy} de caminho feliz).`}

## ${en ? "How to run" : "Como rodar"}

${run[format]}

## ${en ? "Variables" : "Variáveis"}

- \`API_URL\` — ${en ? "API base URL" : "URL base da API"} (${input.baseUrl})
- \`${e.pass("api")}\` — ${en ? "API token / key (never committed)" : "token / chave da API (nunca vai no repositório)"}

${en ? "Tests that create/change/delete data are only included when enabled on the platform." : "Testes que criam/alteram/apagam dados só entram quando habilitados na plataforma."}
${cycles.length ? (en ? `\n**Lifecycle tests (${cycles.length}):** each one creates an item, fetches it using the returned id, updates and deletes it, then checks it is gone (404/410). Use a test environment — they write data.\n` : `\n**Testes de ciclo de vida (${cycles.length}):** cada um cria um item, consulta pelo id devolvido, altera e apaga, e confere que sumiu (404/410). Use um ambiente de testes — eles gravam dados.\n`) : ""}
${warnings.length ? "\n> " + warnings.join("\n> ") + "\n" : ""}`
  );
  if (format !== "postman") files.set(".env.example", `API_URL=${input.baseUrl}\n${e.pass("api")}=\n`);
  return { files, warnings };
}
