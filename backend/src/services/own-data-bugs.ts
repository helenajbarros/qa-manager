/**
 * Falhas do SISTEMA ao excluir o que o robô criou viram bug (erro HTTP/JS na exclusão, ou item que continua
 * na lista depois de confirmado). Limitações do robô (não achou o botão, não achou a confirmação) NÃO viram bug.
 */
import { prisma } from "../config/db";
import { legacyBugTitle, bugTitleHead, bugDescription, bugSteps, bugExpected, bugActual, BugInput } from "./bug-writer";
import { appendHistory, compareFailure, retestNoteText } from "./bug-history";
import { moduleOf, basePathOf } from "./autopilot-generator.service";
import type { DeleteFailure } from "./own-data";
import { publishFile } from "./evidence-storage";
import { showPasswordInBugs, BugAccess } from "./bug-context";

const OPEN = ["OPEN", "IN_PROGRESS", "IN_REVIEW", "REOPENED"];

export function deleteFailureInput(f: DeleteFailure, baseUrl: string, tag: string, registered: string[] = [], shotUrl?: string, access?: BugAccess | null): BugInput {
  let path = "/";
  try {
    path = new URL(f.url).pathname || "/";
  } catch {
    path = f.url;
  }
  const rel = path;
  return {
    module: moduleOf(rel, { base: basePathOf(baseUrl), registered }),
    testTitle: `${f.op === "editar" ? "Editar" : "Excluir"} item criado pelo robô em ${rel}`,
    steps: [
      { action: `Acessar ${f.url}`, expected: "A lista mostra o item criado pelo robô" },
      { action: `Localizar o item “${f.text.slice(0, 60)}” (leva a tag ${tag})`, expected: "O item aparece com o botão de excluir" },
      f.op === "editar"
        ? { action: "Clicar em Editar, alterar o nome e salvar", expected: "A alteração é salva e aparece na lista, sem mensagem de erro" }
        : { action: "Clicar em Excluir e confirmar", expected: "O item é excluído e some da lista, sem mensagem de erro" },
    ],
    baseUrl,
    pageUrl: f.url,
    errorMessage: f.detail,
    networkErrors: (f.http || []).map((h) => ({ url: h.url, status: h.status, method: h.method })),
    severity: f.kind === "persist" ? "MINOR" : "MAJOR",
    priority: f.kind === "persist" ? "MEDIUM" : "HIGH",
    category: "sistema",
    runLabel: "CRUD do Autopilot (criar, ler, editar, excluir — itens com a tag do robô)",
    ...(shotUrl ? { evidence: { screenshot: shotUrl } } : {}),
    ...(access?.username || access?.profile ? { access } : {}),
  };
}

export async function reportDeleteFailures(projectId: string, baseUrl: string, failures: DeleteFailure[], tag: string, registered: string[] = [], auth?: { profile?: string; username?: string; password?: string | null } | null): Promise<{ created: number; reopened: number; existing: number }> {
  const out = { created: 0, reopened: 0, existing: 0 };
  const seen = new Set<string>();
  for (const f of failures.slice(0, 10)) {
    // print da falha: sobe para o Drive/R2 (só o link vai no bug); sem armazenamento, fica o caminho local
    const shotUrl = f.shot ? await publishFile(f.shot, projectId).catch(() => f.shot) : undefined;
    // dados de acesso do robô (perfil, login; a senha só em homologação/teste, como nos outros bugs)
    const access: BugAccess | null = auth && (auth.username || auth.profile)
      ? { profile: auth.profile, username: auth.username, password: showPasswordInBugs(baseUrl) ? auth.password ?? null : null }
      : null;
    const input = deleteFailureInput(f, baseUrl, tag, registered, shotUrl, access);
    const head = bugTitleHead(input.module, input.testTitle);
    if (seen.has(head)) continue; // um bug por tela, mesmo que vários itens falhem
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
      const kind = compareFailure(closed.actualResult, actual);
      await prisma.bug.update({ where: { id: closed.id }, data: { status: "REOPENED", reopenCount: { increment: 1 }, actualResult: actual, description: appendHistory(closed.description || "", retestNoteText({ kind, date: new Date(), actual, previousActual: closed.actualResult })) } });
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
        evidenceUrls: shotUrl ? [shotUrl] : [],
      },
    });
    out.created++;
  }
  return out;
}
