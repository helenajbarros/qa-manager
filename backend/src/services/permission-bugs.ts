/** Divergências entre a matriz de permissões declarada e o que o sistema fez viram bug [SEGURANÇA], um por perfil+tela+tipo. */
import { prisma } from "../config/db";
import { legacyBugTitle, bugTitleHead, bugDescription, bugSteps, bugExpected, bugActual, BugInput } from "./bug-writer";
import { appendHistory, compareFailure, retestNoteText } from "./bug-history";
import type { PermFinding } from "./permissions.service";

const OPEN = ["OPEN", "IN_PROGRESS", "IN_REVIEW", "REOPENED"];

function symptom(f: PermFinding): string {
  const act = /botão de (\w+)/.exec(f.message)?.[1] || "ação";
  switch (f.kind) {
    case "acesso-indevido": return "tela proibida abriu para este perfil";
    case "acesso-negado": return "tela permitida não abriu para este perfil";
    case "acao-indevida": return `botão de ${act} visível sem permissão`;
    default: return `botão de ${/poder (\w+)/.exec(f.message)?.[1] || "ação"} ausente para quem tem permissão`;
  }
}

export function permissionBugInput(f: PermFinding, baseUrl: string): BugInput {
  const url = new URL(f.path, baseUrl).href;
  const deny = f.kind === "acesso-indevido";
  return {
    module: "Permissões",
    label: "SEGURANÇA",
    testTitle: `Perfil “${f.profile}” em ${f.path}`,
    steps: [
      { action: `Entrar no sistema com o perfil “${f.profile}”`, expected: "Login realizado" },
      { action: `Acessar ${f.path}`, expected: f.kind === "acesso-indevido" ? "O acesso é negado ou a tela não abre" : f.kind === "acesso-negado" ? "A tela abre normalmente" : f.kind === "acao-indevida" ? "O botão não aparece para este perfil" : "O botão aparece para este perfil" },
    ],
    baseUrl,
    pageUrl: url,
    errorMessage: `${symptom(f)}\n${f.message}`,
    severity: f.severity === "alto" ? "CRITICAL" : "MAJOR",
    priority: deny || f.severity === "alto" ? "HIGH" : "MEDIUM",
    category: "sistema",
    runLabel: "Matriz de permissões do Autopilot (conferência sem alterar dados)",
  };
}

export async function reportPermissionFindings(projectId: string, baseUrl: string, findings: PermFinding[]): Promise<{ created: number; reopened: number; existing: number }> {
  const out = { created: 0, reopened: 0, existing: 0 };
  const seen = new Set<string>();
  for (const f of findings.slice(0, 30)) {
    const input = permissionBugInput(f, baseUrl);
    const head = `${bugTitleHead("Permissões", input.testTitle, "falha", "SEGURANÇA")} — ${symptom(f)}`;
    if (seen.has(head)) continue;
    seen.add(head);
    const actual = bugActual(input);
    const open = await prisma.bug.findFirst({ where: { projectId, title: { startsWith: head }, status: { in: OPEN as any } } });
    if (open) {
      if (compareFailure(open.actualResult, actual) === "novo") {
        await prisma.bug.update({ where: { id: open.id }, data: { actualResult: actual, description: appendHistory(open.description || "", retestNoteText({ kind: "novo", date: new Date(), actual, previousActual: open.actualResult })) } });
      }
      out.existing++;
      continue;
    }
    const closed = await prisma.bug.findFirst({ where: { projectId, title: { startsWith: head }, status: { in: ["RESOLVED", "CLOSED"] } }, orderBy: { updatedAt: "desc" } });
    if (closed) {
      await prisma.bug.update({ where: { id: closed.id }, data: { status: "REOPENED", reopenCount: { increment: 1 }, actualResult: actual, description: appendHistory(closed.description || "", retestNoteText({ kind: compareFailure(closed.actualResult, actual), date: new Date(), actual, previousActual: closed.actualResult })) } });
      out.reopened++;
      continue;
    }
    await prisma.bug.create({
      data: {
        projectId,
        title: legacyBugTitle(input),
        description: bugDescription(input),
        stepsToReproduce: bugSteps(input),
        expectedResult: bugExpected(input),
        actualResult: actual,
        environment: baseUrl,
        severity: input.severity as any,
        priority: input.priority as any,
        evidenceUrls: [],
      },
    });
    out.created++;
  }
  return out;
}
