import { layerLabel, bugTitle as bugWriterTitle, bugDescription as bugWriterDescription, bugSteps, bugExpected, bugActual, BugInput } from "./bug-writer";
import { moduleOf } from "./autopilot-generator.service";
import { prisma } from "../config/db";
import { runExploratoryCrawl } from "./exploratory.service";
import { investigateFailure } from "./investigator.service";
import { buildLeads, formatProbableCause } from "./failure-leads";
import { syncBugToIntegrations, notifySlack } from "./integrations.service";
import { getProjectAuth } from "./test-data.service";
import { ensureCaseForExploredPage } from "./explore-case";

/**
 * Roda a exploração de verdade e atualiza a ExploratorySession + suas
 * páginas no banco. Chamado pelo worker da fila (exploration.worker.ts) —
 * a sessão já existe com status RUNNING antes de chegar aqui.
 */
export async function processExploration(sessionId: string): Promise<void> {
  const session = await prisma.exploratorySession.findUnique({ where: { id: sessionId } });
  if (!session) throw new Error("Sessão de exploração não encontrada");

  const project = await prisma.project.findUnique({ where: { id: session.projectId } });

  const projectAuth = project ? await getProjectAuth(project) : undefined;
  const auth = projectAuth ? { ...projectAuth, loginUrl: projectAuth.loginUrl || session.startUrl } : undefined;

  try {
    const result = await runExploratoryCrawl(session.startUrl, {
      maxPages: session.maxPages,
      fillForms: session.interactWithForms,
      auth,
    });

    await prisma.exploratoryPage.createMany({
      data: result.pages.map((p) => ({
        sessionId: session.id,
        url: p.url,
        title: p.title,
        screenshotUrl: p.screenshotUrl,
        consoleErrors: p.consoleErrors,
        httpErrors: p.httpErrors,
        formsFound: p.formsFound,
        linksFound: p.linksFound,
        formInteractions: p.formInteractions.length > 0 ? p.formInteractions : undefined,
      })),
    });

    // Cada página com erro de console ou HTTP vira um bug automaticamente,
    // já com a análise do Agente Investigador quando possível.
    for (const p of result.pages) {
      if (p.consoleErrors.length || p.httpErrors.length) {
        const descriptionParts = [
          p.consoleErrors.length
            ? `Erros de console/JS:\n${p.consoleErrors.slice(0, 5).join("\n")}`
            : "",
          p.httpErrors.length
            ? `Requisições com erro:\n${p.httpErrors.map((e) => `${e.status} ${e.url}`).join("\n")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n");

        const investigation = await investigateFailure({
          testCaseTitle: `Exploração autônoma em ${p.url}`,
          consoleLogs: p.consoleErrors,
          networkErrors: p.httpErrors,
        });

        const pagePath = (() => { try { return new URL(p.url).pathname || "/"; } catch { return p.url; } })();
        const cause = formatProbableCause(investigation, buildLeads({ consoleLogs: p.consoleErrors, networkErrors: p.httpErrors }));
        const writerInput: BugInput = {
          module: moduleOf(pagePath),
          testTitle: `Navegação exploratória em ${pagePath}`,
          label: layerLabel({ errorMessage: p.consoleErrors[0] || (p.httpErrors[0] ? `HTTP ${p.httpErrors[0].status} em ${p.httpErrors[0].url}` : ""), consoleLogs: p.consoleErrors, networkErrors: p.httpErrors }),
          steps: [{ action: `Acessar ${p.url}`, expected: "A página carrega sem erros de JavaScript nem de requisição" }],
          pageUrl: p.url,
          consoleLogs: p.consoleErrors,
          networkErrors: p.httpErrors,
          errorMessage: p.consoleErrors[0] || (p.httpErrors[0] ? `HTTP ${p.httpErrors[0].status} em ${p.httpErrors[0].url}` : "Erro detectado durante a navegação"),
          severity: "MAJOR",
          priority: "MEDIUM",
          probableCause: cause,
          suggestedFix: investigation?.suggestedFix,
          evidence: { screenshot: p.screenshotUrl },
          runLabel: "exploração autônoma",
        };
        const bugTitle = bugWriterTitle(writerInput);
        const bugDescription = bugWriterDescription(writerInput);

        const bug = await prisma.bug.create({
          data: {
            projectId: session.projectId,
            title: bugTitle,
            description: bugDescription,
            stepsToReproduce: bugSteps(writerInput),
            expectedResult: bugExpected(writerInput),
            actualResult: bugActual(writerInput),
            environment: p.url,
            severity: "MAJOR",
            priority: "MEDIUM",
            evidenceUrls: p.screenshotUrl ? [p.screenshotUrl] : [],
            probableCause: cause,
            suggestedFix: investigation?.suggestedFix,
            investigationData: {
              consoleLogs: p.consoleErrors,
              networkErrors: p.httpErrors,
            },
          },
        });

        // bug achado explorando não tem caso de teste: cria (ou reaproveita) o do cenário e liga o bug a ele
        try {
          const tc = await ensureCaseForExploredPage(prisma as any, {
            projectId: session.projectId, pagePath, module: moduleOf(pagePath), url: p.url,
            errorSummary: p.consoleErrors[0] || (p.httpErrors[0] ? `HTTP ${p.httpErrors[0].status}` : ""),
          });
          await prisma.bug.update({ where: { id: bug.id }, data: { testCaseId: tc.id } });
        } catch (e: any) {
          console.error("[explore] não consegui criar/ligar o caso do bug:", e?.message);
        }

        await syncBugToIntegrations(session.projectId, bug.id, {
          title: bugTitle,
          description: bugDescription,
          severity: "MAJOR",
          priority: "MEDIUM",
        });
      }
    }

    await prisma.exploratorySession.update({
      where: { id: session.id },
      data: {
        status: "COMPLETED",
        pagesVisited: result.pages.length,
        totalErrors: result.totalErrors,
        authMessage: result.authMessage,
        finishedAt: new Date(),
      },
    });

    await notifySlack(
      session.projectId,
      `🧭 Exploração concluída: ${result.pages.length} página(s) visitada(s), ${result.totalErrors} erro(s) encontrado(s).`
    );
  } catch (err: any) {
    const errorMessage = err?.message || "Erro desconhecido";
    await prisma.exploratorySession.update({
      where: { id: session.id },
      data: { status: "FAILED", finishedAt: new Date(), errorMessage },
    });
    await notifySlack(session.projectId, `⚠️ Exploração falhou: ${session.startUrl}\n${errorMessage}`);
    throw err;
  }
}
