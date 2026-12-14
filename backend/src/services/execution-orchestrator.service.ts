import { classifyFailure } from "./failure-classifier";
import { prisma } from "../config/db";
import { executeTestCase } from "./executor.service";
import { compareWithBaseline, VISUAL_REGRESSION_THRESHOLD_PERCENT } from "./visual.service";
import { investigateFailure } from "./investigator.service";
import { buildLeads, formatProbableCause } from "./failure-leads";
import { appendHistory, compareFailure, relatedKey, retestNoteText } from "./bug-history";
import { enrichSteps } from "./case-enricher";
import { doubtReasons, layerLabel, bugTitle, bugTitleHead, bugTitleHeads, bugTitleStarts, testLabel, bugDescription, bugSteps, bugExpected, bugActual, BugInput } from "./bug-writer";
import { syncBugToIntegrations, notifySlack } from "./integrations.service";
import { clearExecutionViewers } from "./live-stream.service";
import { networkLogMode, saveNetworkLog } from "./network-log";
import fs from "fs";
import path from "path";
import { toHar, NetFailure } from "./network-evidence";
import { stripTrailingSlash } from "../utils/url";
import { extractTestData, showPasswordInBugs } from "./bug-context";
import { publishFile } from "./evidence-storage";
import { applyTestData, getProjectAuth, resolveCaseAuth } from "./test-data.service";

/**
 * Orquestra uma execução completa: roda o script (Agente Executor),
 * compara com o baseline visual (Agente Visual), e se falhar, investiga
 * a causa (Agente Investigador) e abre o bug. É chamado pelo worker da
 * fila (execution.worker.ts) — a Execution já existe no banco com status
 * PENDING antes de chegar aqui.
 */
export interface ProcessOptions {
  videoMode?: string;
  slowMo?: number;
  /** perfil escolhido para a rodada do Autopilot (o perfil citado no caso continua valendo mais) */
  profile?: string;
  /** bloqueia e simula gravações no sistema (conferência) */
  noWrites?: boolean;
}

export async function processExecution(
  executionId: string,
  live?: boolean,
  opts: ProcessOptions = {}
): Promise<void> {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: executionId },
      include: { testCase: { include: { project: true } } },
    });
    if (!execution) throw new Error("Execução não encontrada");

    const testCase = execution.testCase;
    if (!testCase.automationScript) {
      await prisma.execution.update({
        where: { id: executionId },
        data: { status: "BLOCKED", notes: "Caso de teste sem script de automação." },
      });
      return;
    }

    const project = testCase.project;
    // Casos gravados (Agente Gravador) já capturaram o login de verdade
    // como parte dos passos — aplicar TAMBÉM o login automático do
    // projeto faria logar duas vezes, e a segunda tentativa trava
    // procurando campos que já sumiram da tela. MAS só pula de verdade
    // se o script REALMENTE tiver um passo de senha — sem essa checagem,
    // um caso "gravado" que perdeu o passo de login (ação não capturada,
    // "pular login" que não funcionou no site, etc.) ficava sem login
    // nenhum: nem o gravado (que não existe), nem o automático (pulado
    // por engano).
    const tags = testCase.tags || [];
    const scriptHasPasswordStep = /password|senha/i.test(testCase.automationScript || "");
    // "sem-login": testes da própria tela de login (Autopilot) — não podem começar já logados.
    const skipAutoLogin =
      tags.includes("sem-login") ||
      (tags.includes("gravado") && !tags.includes("auto-login") && scriptHasPasswordStep);
    // Perfis da Massa de dados (ou o login único do projeto): senha decifrada só aqui, na hora de rodar.
    // a pré-condição pode pedir um perfil ("Usuário logado como Gestor"): entra com o login desse perfil
    const resolved = skipAutoLogin ? { auth: undefined, missingProfile: undefined } : await resolveCaseAuth(project, (testCase as any).preconditions, (opts as any).profile);
    const auth = resolved.auth;

    // Testes de UI são inerentemente um pouco instáveis (elemento demora
    // meio segundo a mais pra aparecer, uma requisição de rede atrasa)
    // — antes de marcar como falha de verdade e abrir um bug, tenta de
    // novo algumas vezes. Só falha "pra valer" se falhar consistentemente.
    // NÃO repete no modo "ver ao vivo": quem está assistindo quer ver o
    // que aconteceu na hora, não uma tentativa escondida por trás.
    const MAX_ATTEMPTS = live ? 1 : 3;
    let result;
    let attempts = 0;
    let appliedScript = "";
    while (true) {
      attempts++;
      if (resolved.missingProfile) {
        result = {
          status: "FAILED" as const,
          durationMs: 0,
          stepScreenshots: [],
          consoleLogs: [],
          networkErrors: [],
          errorMessage: `Login automático falhou: o caso pede o perfil “${resolved.missingProfile}”, mas não há um login com esse nome em Massa de dados. Cadastre o login desse perfil (o robô não usa outro perfil no lugar, para não enganar o resultado).`,
        } as any;
        break;
      }
      appliedScript = await applyTestData(project, testCase.automationScript);
      result = await executeTestCase({
        // {{perfil.senha}}, {{cpf_valido}}… viram valores reais só agora (valores novos a cada tentativa)
        automationScript: appliedScript,
        baseUrl: stripTrailingSlash(testCase.project.baseUrl),
        testCaseId: testCase.id,
        auth: auth && auth.loginUrl ? auth : undefined,
        live,
        executionId,
        videoMode: opts.videoMode as any,
        slowMo: opts.slowMo,
        noWrites: opts.noWrites,
      });
      if (result.status !== "FAILED" || attempts >= MAX_ATTEMPTS) break;
      await new Promise((resolve) => setTimeout(resolve, 2000)); // respiro antes da próxima tentativa
    }
    const retried = attempts > 1;

  const visualDiff = result.screenshotPath
    ? compareWithBaseline(testCase.id, result.screenshotPath)
    : null;

  const isVisualRegression =
    !!visualDiff && visualDiff.diffPercent > VISUAL_REGRESSION_THRESHOLD_PERCENT;

  const finalStatus = isVisualRegression ? "FAILED" : result.status;

  await prisma.execution.update({
    where: { id: executionId },
    data: {
      status: finalStatus,
      durationMs: result.durationMs,
      evidenceUrl: result.evidenceUrl,
      loginScreenshotUrl: result.loginScreenshotUrl,
      stepScreenshots: result.stepScreenshots,
      videoUrl: result.videoUrl,
      visualDiffUrl: visualDiff?.diffUrl,
      visualDiffPercent: visualDiff?.diffPercent,
      notes: retried && result.errorMessage
        ? `${result.errorMessage}\n\n(Falhou consistentemente em ${attempts} tentativas — não foi instabilidade pontual.)`
        : result.errorMessage,
    },
  });

  if (finalStatus === "PASSED") {
    // o teste que tinha bug aberto passou agora: marca "em revisão" para a pessoa confirmar e fechar
    const passLabel = testLabel(testCase.title, testCase.tags as string[], testCase.automationScript);
    const passHeads = [...bugTitleHeads(testCase.module, testCase.title, "falha", passLabel), ...bugTitleStarts(testCase.module, "falha", passLabel)];
    const fixing = await prisma.bug.findMany({ where: { testCaseId: testCase.id, status: { in: ["OPEN", "IN_PROGRESS", "REOPENED"] }, OR: passHeads.map((h) => ({ title: { startsWith: h } })) } }).catch(() => [] as any[]);
    for (const b of fixing) {
      await prisma.bug.update({ where: { id: b.id }, data: { status: "IN_REVIEW", description: appendHistory(b.description || "", retestNoteText({ kind: "passou", date: new Date() })) } }).catch(() => {});
    }
  }

  // rede e console da execução (como o DevTools): padrão só quando falha; NETWORK_LOG=all guarda todas, off nunca
  {
    const mode = networkLogMode();
    const log = (result as any).networkLog;
    if (log && log.length && (mode === "all" || (mode === "failed" && finalStatus === "FAILED"))) {
      saveNetworkLog(execution.id, { savedAt: new Date().toISOString(), pageUrl: (result as any).pageUrl, entries: log, console: (result.consoleLogs || []).slice(0, 200), cut: log.length >= 150 });
    }
  }

  if (finalStatus === "FAILED") {
    // evidências por link (R2): sobe o print e só o link vai no bug; sem R2 configurado, continua local
    // no bug vai o print com o erro marcado em vermelho, quando existe; senão, o print normal
    const shotUrl = await publishFile((result as any).markedUrl || result.evidenceUrl, testCase.projectId);
    const diffUrl = await publishFile(visualDiff?.diffUrl, testCase.projectId);
    const evidenceUrls = [shotUrl, diffUrl].filter(
      (u): u is string => !!u
    );
    // mini-HAR só com as chamadas que falharam (sem segredos): anexado ao bug como evidência
    let harUrl: string | undefined;
    const netDetails = (result as any).networkDetails as NetFailure[] | undefined;
    if (netDetails?.length) {
      try {
        const dir = path.join(__dirname, "..", "..", "uploads", "har");
        fs.mkdirSync(dir, { recursive: true });
        const name = `${testCase.id}-${Date.now()}.har`;
        fs.writeFileSync(path.join(dir, name), JSON.stringify(toHar(netDetails)));
        harUrl = (await publishFile(`/uploads/har/${name}`, testCase.projectId)) || `/uploads/har/${name}`;
        evidenceUrls.push(harUrl);
      } catch {
        /* sem HAR: o bug sai igual, só com o texto */
      }
    }

    const investigation = await investigateFailure({
      testCaseTitle: testCase.title,
      errorMessage: result.errorMessage,
      consoleLogs: result.consoleLogs,
      networkErrors: result.networkErrors,
      visualDiffPercent: isVisualRegression ? visualDiff?.diffPercent : undefined,
    });

    const cls = classifyFailure(result.errorMessage, result.networkErrors as any);
    const isVisual = isVisualRegression && !result.errorMessage;
    const severity = isVisual ? "MINOR" : cls.category === "teste" ? "MINOR" : "MAJOR";
    const priority = isVisual ? "MEDIUM" : cls.category === "teste" ? "LOW" : "HIGH";
    const classNote = `[Causa provável: ${cls.category} — ${cls.reason}]`;
    // caso sugerido pela IA que só "não achou o elemento/texto esperado": o caso pode estar errado, não o sistema — não abre bug, pede revisão
    const aiSuggested = ((testCase.tags as string[]) || []).includes("ia-sugerido");
    const hasSystemEvidence = /Erro JS:|pageerror|Uncaught|TypeError|ReferenceError|HTTP [45]\d\d em /i.test(String(result.errorMessage || "")) || ((result.networkErrors as any[]) || []).some((n) => n?.status >= 400 && ![502, 503, 504].includes(n.status));
    if (aiSuggested && !isVisual && cls.category !== "ambiente" && !hasSystemEvidence) {
      await prisma.execution.update({ where: { id: executionId }, data: { notes: `[Causa provável: teste — caso sugerido pela IA que não encontrou o resultado esperado; revise o caso antes de tratar como bug do sistema]\n${result.errorMessage || ""}`.trim() } }).catch(() => {});
      return;
    }
    if (cls.category === "ambiente" && !isVisual) {
      // não é bug do sistema: registra na execução e não abre bug
      await prisma.execution.update({ where: { id: executionId }, data: { notes: `${classNote}\n${result.errorMessage || ""}`.trim() } }).catch(() => {});
      await notifySlack(testCase.projectId, `⚠️ Ambiente indisponível durante *${testCase.title}* — não abri bug. ${cls.reason}`);
      return;
    }

    const steps = enrichSteps({ title: testCase.title, module: testCase.module, startPath: (testCase as any).startPath, steps: testCase.steps, profile: (auth as any)?.profile });
    const visualOnly = isVisualRegression && !result.errorMessage;
    const probableCause = formatProbableCause(investigation, buildLeads({ errorMessage: result.errorMessage, consoleLogs: result.consoleLogs, networkErrors: result.networkErrors as any, visualDiffPercent: isVisualRegression ? visualDiff?.diffPercent : undefined, classification: cls }));
    const baseLabel = testLabel(testCase.title, testCase.tags as string[], testCase.automationScript, result.errorMessage);
    // camada (front/back/API) quando o teste não é de um tipo especial (mobile, segurança, acessibilidade, performance)
    const label = baseLabel || layerLabel({ errorMessage: result.errorMessage, consoleLogs: result.consoleLogs, networkErrors: result.networkErrors as any, visualDiffPercent: isVisualRegression ? visualDiff?.diffPercent : undefined });
    const writerInput: BugInput = {
      mobile: label === "MOBILE",
      label,
      module: testCase.module,
      testTitle: testCase.title,
      steps,
      baseUrl: stripTrailingSlash(testCase.project.baseUrl),
      access: auth ? { profile: (auth as any).profile, username: auth.username, password: showPasswordInBugs(testCase.project.baseUrl) ? auth.password : null } : undefined,
      testData: extractTestData(appliedScript),
      script: appliedScript,
      doubts: doubtReasons({ title: testCase.title, aiSuggested, category: cls.category, script: appliedScript, errorMessage: result.errorMessage, networkErrors: result.networkErrors as any, netDetails }),
      preconditions: (testCase as any).preconditions,
      startPath: (testCase as any).startPath,
      showSecrets: showPasswordInBugs(testCase.project.baseUrl),
      pageUrl: (result as any).pageUrl,
      errorMessage: result.errorMessage,
      consoleLogs: result.consoleLogs,
      networkErrors: result.networkErrors as any,
      netDetails,
      harUrl,
      failedStep: (result.stepScreenshots || []).slice(-1)[0]?.label,
      visualDiffPercent: isVisualRegression ? visualDiff?.diffPercent : undefined,
      severity,
      priority,
      category: cls.category,
      attempts: retried ? attempts : undefined,
      probableCause,
      suggestedFix: investigation?.suggestedFix,
      evidence: { screenshot: shotUrl, diff: diffUrl, video: result.videoUrl },
      measure: (result as any).measure,
    };
    const bugTitleText = bugTitle(writerInput);
    const bugDescriptionText = bugDescription(writerInput);

    // Retestar não pode virar spam: se já existe um bug aberto igual para este teste, reaproveita;
    // se o bug já tinha sido resolvido e voltou, reabre (regressão) em vez de criar outro.
    const existingBug = await prisma.bug.findFirst({
      where: { testCaseId: testCase.id, OR: [...bugTitleHeads(testCase.module, testCase.title, visualOnly ? "visual" : "falha", label), ...bugTitleHeads(testCase.module, testCase.title, visualOnly ? "visual" : "falha", baseLabel), ...bugTitleStarts(testCase.module, visualOnly ? "visual" : "falha", label), ...bugTitleStarts(testCase.module, visualOnly ? "visual" : "falha", baseLabel)].map((h) => ({ title: { startsWith: h } })), status: { in: ["OPEN", "IN_PROGRESS", "IN_REVIEW", "REOPENED"] } },
      orderBy: { createdAt: "desc" },
    });
    const closedBug = existingBug
      ? null
      : await prisma.bug.findFirst({
          where: { testCaseId: testCase.id, OR: [...bugTitleHeads(testCase.module, testCase.title, visualOnly ? "visual" : "falha", label), ...bugTitleHeads(testCase.module, testCase.title, visualOnly ? "visual" : "falha", baseLabel), ...bugTitleStarts(testCase.module, visualOnly ? "visual" : "falha", label), ...bugTitleStarts(testCase.module, visualOnly ? "visual" : "falha", baseLabel)].map((h) => ({ title: { startsWith: h } })), status: { in: ["RESOLVED", "CLOSED"] } },
          orderBy: { updatedAt: "desc" },
        });
    // comentário no bug: voltou depois da correção? mesmo erro ou erro novo? parece ligado a outro bug aberto?
    const prevBug = existingBug || closedBug;
    const nowActual = bugActual(writerInput);
    let historyNote: string | null = null;
    if (prevBug) {
      const kind = compareFailure(prevBug.actualResult, nowActual);
      const wasFixed = !!closedBug || prevBug.status === "IN_REVIEW";
      if (wasFixed || kind === "novo") {
        const key = relatedKey(nowActual);
        const others = key
          ? (await prisma.bug.findMany({ where: { projectId: testCase.projectId, id: { not: prevBug.id }, status: { in: ["OPEN", "IN_PROGRESS", "REOPENED"] } }, select: { title: true, actualResult: true }, take: 60 }).catch(() => [] as any[]))
              .filter((o: any) => relatedKey(o.actualResult) === key)
              .map((o: any) => String(o.title).slice(0, 90))
          : [];
        historyNote = retestNoteText({ kind: wasFixed ? kind : "novo", date: new Date(), actual: nowActual, previousActual: prevBug.actualResult, related: others });
      }
    }
    // o erro MUDOU no reteste: não mexe no bug antigo; abre um bug novo vinculado a ele (o QA vê os dois e a relação)
    const errorChanged = !!(prevBug && String(prevBug.actualResult || "").trim() && compareFailure(prevBug.actualResult, nowActual) === "novo" && !visualOnly);
    if (errorChanged && prevBug) {
      const oldTitle = String(prevBug.title);
      const taken = await prisma.bug.findFirst({ where: { projectId: testCase.projectId, title: bugTitleText } }).catch(() => null);
      const newTitle = taken ? `${bugTitleText} (reteste de ${new Date().toLocaleDateString("pt-BR")})`.slice(0, 200) : bugTitleText;
      const linkLine = `VINCULADO AO BUG ANTERIOR [ap:${prevBug.id}]\nNo reteste de ${new Date().toLocaleString("pt-BR")} o erro deste caso MUDOU. Bug anterior: ${oldTitle}\nErro antes: ${String(prevBug.actualResult).replace(/\s+/g, " ").slice(0, 260)}\nErro agora: ${String(nowActual).replace(/\s+/g, " ").slice(0, 260)}`;
      const linked = await prisma.bug.create({
        data: {
          projectId: testCase.projectId,
          testCaseId: testCase.id,
          executionId: execution.id,
          title: newTitle,
          description: `${linkLine}\n\n${bugDescriptionText}`,
          stepsToReproduce: bugSteps(writerInput),
          expectedResult: bugExpected(writerInput),
          environment: stripTrailingSlash(testCase.project.baseUrl),
          actualResult: nowActual,
          severity,
          priority,
          evidenceUrls,
          probableCause,
          suggestedFix: investigation?.suggestedFix,
          investigationData: { consoleLogs: result.consoleLogs, networkErrors: result.networkErrors, videoUrl: result.videoUrl, ...((result as any).measure ? { measure: (result as any).measure } : {}) },
        },
      });
      await prisma.bug.update({ where: { id: prevBug.id }, data: { description: appendHistory(prevBug.description || "", `O erro MUDOU no reteste de ${new Date().toLocaleString("pt-BR")}: foi aberto um bug novo vinculado a este (${newTitle}). Erro agora: ${String(nowActual).replace(/\s+/g, " ").slice(0, 260)}`) } }).catch(() => {});
      await syncBugToIntegrations(testCase.projectId, linked.id, { title: newTitle, description: linked.description, severity, priority });
      await notifySlack(testCase.projectId, `🔗 O erro de *${testCase.title}* mudou no reteste: abri um bug novo vinculado ao anterior.`);
    }
    if (!errorChanged && existingBug && existingBug.status === "IN_REVIEW") {
      await prisma.bug.update({ where: { id: existingBug.id }, data: { status: "REOPENED", reopenCount: { increment: 1 }, executionId: execution.id, actualResult: nowActual, ...(historyNote ? { description: appendHistory(existingBug.description || "", historyNote) } : {}) } });
    } else if (!errorChanged && existingBug && historyNote) {
      await prisma.bug.update({ where: { id: existingBug.id }, data: { actualResult: nowActual, description: appendHistory(existingBug.description || "", historyNote) } });
    }
    const bug = errorChanged ? prevBug : existingBug || (closedBug
      ? await prisma.bug.update({
          where: { id: closedBug.id },
          data: { status: "REOPENED", reopenCount: { increment: 1 }, executionId: execution.id, actualResult: nowActual, evidenceUrls, ...(historyNote ? { description: appendHistory(closedBug.description || "", historyNote) } : {}) },
        })
      : await prisma.bug.create({
      data: {
        projectId: testCase.projectId,
        testCaseId: testCase.id,
        executionId: execution.id,
        title: bugTitleText,
        description: bugDescriptionText,
        stepsToReproduce: bugSteps(writerInput),
        expectedResult: bugExpected(writerInput),
        environment: stripTrailingSlash(testCase.project.baseUrl),
        actualResult: bugActual(writerInput),
        severity,
        priority,
        evidenceUrls,
        probableCause,
        suggestedFix: investigation?.suggestedFix,
        investigationData: {
          consoleLogs: result.consoleLogs,
          networkErrors: result.networkErrors,
          videoUrl: result.videoUrl,
          ...((result as any).measure ? { measure: (result as any).measure } : {}),
        },
      },
    }));
    // bug que já existia (ou reaberto): guarda também a medição mais recente da tela, para a nota de investigação
    if ((result as any).measure && bug?.id) {
      const prevData = (bug as any).investigationData && typeof (bug as any).investigationData === "object" ? (bug as any).investigationData : {};
      await prisma.bug.update({ where: { id: bug.id }, data: { investigationData: { ...prevData, measure: (result as any).measure } } }).catch(() => undefined);
    }

    // Sincroniza com GitHub/Jira (se configurados) e notifica no Slack —
    // tudo best-effort, não derruba o fluxo se alguma integração falhar.
    if (!existingBug && !closedBug) {
      await syncBugToIntegrations(testCase.projectId, bug.id, {
        title: bugTitleText,
        description: bugDescriptionText,
        severity,
        priority,
      });
    }
  }

  // Notificação de conclusão do job da fila (independente de bug) — só
  // dispara se o projeto tiver a integração Slack configurada.
  await notifySlack(
    testCase.projectId,
    `${finalStatus === "PASSED" ? "✅" : "❌"} Execução concluída: *${testCase.title}* — ${finalStatus}`
  );
  } finally {
    // Libera a "vaga" ao vivo pro próximo poder rodar, mesmo se algo
    // tiver dado erro no meio do caminho.
    if (live) clearExecutionViewers(executionId);
  }
}
