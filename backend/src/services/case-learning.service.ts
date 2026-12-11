import { prisma } from "../config/db";
import { inferFieldType, invalidValuesForField, keyFromSelector, learn, FieldRule, LearnedObservation } from "./test-data.service";
import { validateAutomationScript } from "./script-safety.service";
import { js } from "./recording-builder.service";
import type { GeneratedTest } from "./autopilot-generator.service";

/**
 * Aprender com os casos de teste que já existem (gravados, importados, criados pela IA):
 *  1) valores que casos APROVADOS digitam em cada campo → sugestões no dicionário;
 *  2) variações negativas: do caso feliz, gera "mesmo caminho, mas com valor inválido
 *     em e-mail/CPF/CNPJ" e espera que o envio seja bloqueado.
 * Só aprende com casos que passaram na última execução, e tudo vira sugestão até você aprovar.
 */

const STR = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;
const FILL_RE = new RegExp(String.raw`page\.fill\(\s*${STR}\s*,\s*${STR}\s*\)`);

function unquote(lit: string): string {
  if (lit.startsWith('"')) {
    try {
      return JSON.parse(lit);
    } catch {
      return lit.slice(1, -1);
    }
  }
  return lit.slice(1, -1).replace(/\\'/g, "'");
}

export interface ScriptFill {
  line: number;
  selector: string;
  value: string;
}

export function extractFills(script: string): ScriptFill[] {
  const out: ScriptFill[] = [];
  script.split("\n").forEach((text, line) => {
    const m = text.match(FILL_RE);
    if (m) out.push({ line, selector: unquote(m[1]), value: unquote(m[2]) });
  });
  return out;
}

const isManualCase = (tc: any) => !(tc.tags || []).includes("autopilot");

/** Casos aprovados na última execução (os únicos que servem de exemplo "correto"). */
async function passingManualCases(projectId: string): Promise<any[]> {
  const cases = await prisma.testCase.findMany({
    where: { projectId, isAutomated: true, status: { not: "DEPRECATED" }, automationScript: { not: null } },
  });
  const out: any[] = [];
  for (const tc of cases.filter(isManualCase)) {
    const last = await prisma.execution.findFirst({ where: { testCaseId: tc.id }, orderBy: { executedAt: "desc" } });
    if (last?.status === "PASSED") out.push(tc);
  }
  return out;
}

export async function learnFromTestCases(projectId: string): Promise<{ cases: number; fields: number }> {
  const cases = await passingManualCases(projectId);
  const obs: LearnedObservation[] = [];
  for (const tc of cases) {
    for (const f of extractFills(tc.automationScript)) {
      if (!f.value || f.value.includes("{{")) continue;
      const key = keyFromSelector(f.selector);
      if (!key) continue;
      if (inferFieldType(key) === "password") continue; // nunca aprende senhas
      obs.push({ key, example: f.value.slice(0, 120) });
    }
  }
  const fields = obs.length ? await learn(projectId, obs) : 0;
  return { cases: cases.length, fields };
}

const STRONG_TYPES = ["email", "cpf", "cnpj", "rg", "cnh", "titulo", "pis", "cartao", "renavam"]; // tipos com validação forte: aceitar valor inválido = bug provável
const MAX_VARIATIONS_PER_CASE = 3;

/** Variações negativas de UM caso: executa até o envio, com valor inválido, e espera o envio ser bloqueado. */
export function variationsForCase(tc: { id: string; title: string; module?: string | null; automationScript: string; tags: string[] }, rules: Map<string, FieldRule>): GeneratedTest[] {
  const lines = tc.automationScript.split("\n");
  const tests: GeneratedTest[] = [];
  const seenKeys = new Set<string>();
  for (const fill of extractFills(tc.automationScript)) {
    if (tests.length >= MAX_VARIATIONS_PER_CASE) break;
    const key = keyFromSelector(fill.selector);
    if (!key || seenKeys.has(key)) continue;
    const type = inferFieldType(key);
    if (!STRONG_TYPES.includes(type)) continue;
    const bad = invalidValuesForField(rules, key, type).find((v) => v !== "");
    if (!bad) continue;
    // primeira ação de envio depois do preenchimento (ignora blocos de várias linhas)
    let submit = -1;
    for (let i = fill.line + 1; i < lines.length; i++) {
      if (/^await page\.(click|press)\(.*\);$/.test(lines[i].trim()) && !lines[i].includes("Promise.all")) {
        submit = i;
        break;
      }
    }
    if (submit < 0) continue;
    const mutated = lines.slice(0, submit);
    mutated[fill.line] = mutated[fill.line].replace(FILL_RE, (_all) => `page.fill(${js(fill.selector)}, ${js(bad)})`);
    const script = [
      ...mutated,
      "const __antes = page.url();",
      lines[submit],
      "await page.waitForTimeout(1200);",
      `await stepShot('Depois de enviar com valor inválido');`,
      "expect(page.url()).toBe(__antes);",
    ].join("\n");
    if (!validateAutomationScript(script).ok) continue;
    seenKeys.add(key);
    const keepTags = tc.tags.filter((t) => ["gravado", "auto-login", "sem-login"].includes(t));
    tests.push({
      key: `ap:var:${tc.id}:${key}`,
      title: `${tc.title} — valor inválido em "${key}"`,
      module: tc.module || "Geral",
      type: "FUNCTIONAL",
      priority: "LOW",
      steps: [
        { action: `Repetir o caso "${tc.title}" até o envio, digitando ${JSON.stringify(bad)} em "${key}"`, expected: "O envio é bloqueado e a página não muda" },
      ],
      script,
      tags: ["autopilot", "variacao", ...keepTags],
    });
  }
  return tests;
}

export async function generateVariations(projectId: string, rules: Map<string, FieldRule>): Promise<GeneratedTest[]> {
  const cases = await passingManualCases(projectId);
  return cases.flatMap((tc) => variationsForCase(tc, rules));
}
