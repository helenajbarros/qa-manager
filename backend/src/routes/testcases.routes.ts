import { Router } from "express";
import path from "path";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { generateAutomationScript } from "../services/ai.service";
import { saveBaseline } from "../services/visual.service";
import { executionQueue } from "../config/queue";
import { parseTestPlanDocument, buildE2ECase } from "../services/testplan-import.service";
import {
  startRecording,
  stopRecording,
  getRecordingInfo,
  setRecordingPaused,
  markRecordingPart,
  RecordingAccessError,
} from "../services/recorder.service";
import { buildTestCaseFromActions, splitIntoParts } from "../services/recording-builder.service";
import { parseDevToolsRecording } from "../services/devtools-recording-parser.service";
import { stripTrailingSlash } from "../utils/url";
import { getProjectAuth, learnFromRecording } from "../services/test-data.service";
import { buildProjectZip } from "../services/project-export.service";
import { validateAutomationScript, formatValidationError } from "../services/script-safety.service";
import { parseExcelTestCases } from "../services/excel-import.service";

const router = Router();
router.use(authMiddleware);

router.get("/", async (req, res) => {
  const { projectId } = req.query;
  const testCases = await prisma.testCase.findMany({
    where: projectId ? { projectId: String(projectId) } : undefined,
    include: {
      owner: { select: { id: true, name: true } },
      // Só a execução mais recente — é o que a tela precisa pra mostrar
      // o último resultado mesmo depois de sair e voltar pra tela.
      executions: { orderBy: { executedAt: "desc" }, take: 1 },
      // bugs ligados a este caso (a tela mostra e leva até eles)
      bugs: { select: { id: true, title: true, status: true, severity: true }, orderBy: { createdAt: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json(testCases);
});

router.post("/", async (req, res) => {
  const {
    projectId, title, module, startPath, type, priority, status,
    preconditions, steps, gherkin, tags, testPlanId, requirementId,
  } = req.body;

  if (!projectId || !title || !steps) {
    return res.status(400).json({ error: "projectId, title e steps são obrigatórios" });
  }

  const testCase = await prisma.testCase.create({
    data: {
      projectId, title, module, startPath, type, priority, status,
      preconditions, steps, gherkin, tags: tags || [],
      testPlanId, requirementId,
    },
  });
  res.status(201).json(testCase);
});

// Lista os módulos já usados no projeto — pra popular o filtro de módulo
// na tela de Bugs, sem precisar carregar todos os casos de teste.
// Importa um documento de casos de teste já escrito (padrão "## CT-XXX —
// Título", "**Passos:**" numerados, "**Resultado esperado:**") e cria um
// caso de teste real por seção — sem IA, é parsing estruturado do texto.
router.post("/import", async (req, res) => {
  const { projectId, module, documentText, generateE2E } = req.body;
  if (!projectId || !documentText) {
    return res.status(400).json({ error: "projectId e documentText são obrigatórios" });
  }

  const parsed = parseTestPlanDocument(documentText);
  if (parsed.length === 0) {
    return res.status(400).json({
      error:
        'Nenhum caso reconhecido no documento. Confira se cada caso começa com "## " e tem uma seção "**Passos:**" numerada.',
    });
  }

  const toCreate = [...parsed];
  if (generateE2E) {
    toCreate.push(buildE2ECase(parsed, module));
  }

  const created = await prisma.$transaction(
    toCreate.map((c, i) => {
      const isE2E = !!generateE2E && i === toCreate.length - 1;
      return prisma.testCase.create({
        data: {
          projectId,
          module: module || undefined,
          title: c.title,
          type: isE2E ? "SMOKE" : "FUNCTIONAL",
          priority: isE2E ? "HIGH" : "MEDIUM",
          status: "READY",
          preconditions: c.preconditions || undefined,
          steps: c.steps,
          tags: isE2E ? ["importado", "e2e"] : ["importado"],
        },
      });
    })
  );

  res.status(201).json({ imported: created.length, testCases: created });
});

// Importa casos de teste de uma planilha Excel (.xlsx) — ver
// excel-import.service.ts pro formato esperado, e
// frontend/public/modelo-casos-de-teste.xlsx pro modelo baixável.
// O arquivo chega como base64 (igual outras rotas deste projeto que
// recebem conteúdo de arquivo, sem precisar de upload multipart).
router.post("/import-excel", async (req, res) => {
  const { projectId, module, fileBase64, generateE2E } = req.body;
  if (!projectId || !fileBase64) {
    return res.status(400).json({ error: "projectId e fileBase64 são obrigatórios" });
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(fileBase64, "base64");
  } catch {
    return res.status(400).json({ error: "Arquivo inválido — não foi possível decodificar." });
  }

  const { cases: parsed, warnings } = await parseExcelTestCases(buffer);
  if (parsed.length === 0) {
    return res.status(400).json({
      error: "Nenhum caso de teste reconhecido na planilha.",
      warnings,
    });
  }

  const toCreate: typeof parsed = [...parsed];
  if (generateE2E) {
    toCreate.push(buildE2ECase(parsed, module) as (typeof parsed)[number]);
  }

  const created = await prisma.$transaction(
    toCreate.map((c, i) => {
      const isE2E = !!generateE2E && i === toCreate.length - 1;
      return prisma.testCase.create({
        data: {
          projectId,
          module: (isE2E ? module : c.module || module) || undefined,
          title: c.title,
          type: isE2E ? "SMOKE" : "FUNCTIONAL",
          priority: isE2E ? "HIGH" : "MEDIUM",
          status: "READY",
          preconditions: c.preconditions || undefined,
          steps: c.steps,
          tags: isE2E ? ["importado-excel", "e2e"] : ["importado-excel"],
        },
      });
    })
  );

  res.status(201).json({ imported: created.length, warnings, testCases: created });
});

// Agente Gravador: inicia uma sessão de gravação — abre o Chrome de
// verdade (via VcXsrv) e vai escrevendo o script conforme você interage.
// Agente Gravador: abre um Chrome headless de verdade e começa a
// transmitir a tela (mesmo canal WebSocket do "ver ao vivo"). A partir
// daqui, o front-end conecta no /ws/live?executionId={sessionId} pra
// VER a tela e ENVIAR cliques/teclado de volta — tudo por rede, sem
// depender de nenhuma tela do sistema operacional.
router.post("/record", async (req, res) => {
  const { projectId, startPath, skipLogin } = req.body;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });
  if (!project.baseUrl) {
    return res.status(400).json({ error: "Defina a URL base do projeto antes de gravar." });
  }

  let auth: { loginUrl: string; username: string; password: string; preClickText?: string } | undefined;
  if (skipLogin) {
    auth = await getProjectAuth(project);
    if (!auth) {
      return res.status(400).json({
        error: "Pra pular o login, cadastre um perfil em Massa de dados (ou o Login automático em Projetos → Editar).",
      });
    }
    auth = { ...auth, loginUrl: auth.loginUrl || project.baseUrl };
  }

  const baseUrl = stripTrailingSlash(project.baseUrl) as string;
  const url = startPath ? `${baseUrl}${startPath}` : baseUrl;
  let sessionId: string;
  let loginMessage: string | undefined;
  try {
    ({ sessionId, loginMessage } = await startRecording(url, auth, (req as any).userId));
  } catch (err: any) {
    // limite de gravações simultâneas, Chrome que não abriu etc.
    return res.status(429).json({ error: err?.message || "Não foi possível iniciar a gravação." });
  }

  // Login pedido mas que não deu certo — a gravação já começou mesmo
  // assim (a página carregou, só que provavelmente ainda na tela de
  // login), então avisa em vez de travar o usuário sem conseguir nem
  // começar a gravar.
  const loginWarning = auth && loginMessage && !loginMessage.startsWith("Login realizado") ? loginMessage : undefined;

  res.status(202).json({ sessionId, usedSkipLogin: !!auth && !loginWarning, loginWarning });
});

// Estado da gravação (pausada? quantas ações? quantas partes?).
router.get("/record/:sessionId/status", (req, res) => {
  try {
    res.json(getRecordingInfo(req.params.sessionId, (req as any).userId));
  } catch (err) {
    if (err instanceof RecordingAccessError) return res.status(404).json({ error: err.message });
    throw err;
  }
});

// Pausa/retoma: durante a pausa você continua controlando o navegador, mas
// nada do que fizer vira passo do teste.
router.post("/record/:sessionId/pause", (req, res) => {
  try {
    res.json(setRecordingPaused(req.params.sessionId, !!req.body?.paused, (req as any).userId));
  } catch (err) {
    if (err instanceof RecordingAccessError) return res.status(404).json({ error: err.message });
    throw err;
  }
});

// Marca o começo de uma nova parte (ex.: "Login", "Criar bug").
router.post("/record/:sessionId/part", (req, res) => {
  try {
    res.json(markRecordingPart(req.params.sessionId, String(req.body?.name || ""), (req as any).userId));
  } catch (err) {
    if (err instanceof RecordingAccessError) return res.status(404).json({ error: err.message });
    throw err;
  }
});

// Monta o resultado (teste inteiro + uma versão por parte) a partir das ações.
function buildRecordingResult(
  actions: any[],
  baseUrl: string | undefined,
  finalTitle: string | undefined,
  finalUrl: string | undefined,
  pacing: boolean
) {
  const whole = buildTestCaseFromActions(actions, baseUrl, finalTitle, finalUrl, { pacing });
  const rawParts = splitIntoParts(actions);
  const parts = rawParts.map((part, i) => {
    const last = i === rawParts.length - 1;
    const built = buildTestCaseFromActions(
      part.actions,
      baseUrl,
      last ? finalTitle : undefined,
      last ? finalUrl : undefined,
      { pacing }
    );
    return { name: part.name, ...built };
  });
  return { ...whole, parts, actions, finalTitle, finalUrl };
}

// Encerra a gravação (você clicou em "Parar gravação" na tela) e devolve
// os passos + script já prontos pra revisão, antes de salvar de verdade.
router.post("/record/:sessionId/stop", async (req, res) => {
  const { projectId, pacing } = req.body;
  let result;
  try {
    result = await stopRecording(req.params.sessionId, (req as any).userId);
  } catch (err) {
    if (err instanceof RecordingAccessError) return res.status(404).json({ error: err.message });
    throw err;
  }
  const project = projectId ? await prisma.project.findUnique({ where: { id: projectId } }) : null;
  // Aprendizado: valores digitados na gravação viram sugestões na Massa de dados (nunca senhas).
  if (project) await learnFromRecording(project.id, result.actions as any).catch(() => 0);
  res.json(
    buildRecordingResult(
      result.actions,
      stripTrailingSlash(project?.baseUrl),
      result.finalTitle,
      result.finalUrl,
      !!pacing
    )
  );
});

// Refaz o script a partir das ações já gravadas (ex.: ligou "manter o ritmo").
router.post("/record/build", async (req, res) => {
  const { projectId, actions, finalTitle, finalUrl, pacing } = req.body;
  if (!Array.isArray(actions)) return res.status(400).json({ error: "actions é obrigatório" });
  const project = projectId ? await prisma.project.findUnique({ where: { id: projectId } }) : null;
  res.json(
    buildRecordingResult(actions, stripTrailingSlash(project?.baseUrl), finalTitle, finalUrl, !!pacing)
  );
});

// Cancela sem gerar nada (ex: usuário desistiu no meio).
router.post("/record/:sessionId/cancel", async (req, res) => {
  try {
    await stopRecording(req.params.sessionId, (req as any).userId);
  } catch (err) {
    if (err instanceof RecordingAccessError) return res.status(404).json({ error: err.message });
    throw err;
  }
  res.status(204).send();
});

// Salva vários casos de uma vez: o teste de ponta a ponta e/ou cada parte.
router.post("/record/save-parts", async (req, res) => {
  const { projectId, module, title, usedSkipLogin, items } = req.body;
  if (!projectId || !title || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "projectId, title e items são obrigatórios" });
  }
  for (const it of items) {
    if (!it?.name || !it?.steps || !it?.automationScript) {
      return res.status(400).json({ error: "Cada item precisa de name, steps e automationScript" });
    }
    const safety = validateAutomationScript(it.automationScript);
    if (!safety.ok) return res.status(400).json({ error: `"${it.name}": ${formatValidationError(safety)}` });
  }
  // Só o primeiro item precisa de login automático quando a gravação pulou o login
  // (partes seguintes começam em outra página, mas dependem da mesma sessão).
  const tags = usedSkipLogin ? ["gravado", "auto-login"] : ["gravado"];
  const created = [];
  for (const it of items) {
    created.push(
      await prisma.testCase.create({
        data: {
          projectId,
          module: module || undefined,
          title: it.name === "__whole__" ? `${title} (ponta a ponta)` : `${title} — ${it.name}`,
          type: "FUNCTIONAL",
          priority: "MEDIUM",
          status: "READY",
          steps: it.steps,
          automationScript: it.automationScript,
          isAutomated: true,
          tags: it.name === "__whole__" ? [...tags, "ponta-a-ponta"] : [...tags, "parte"],
        },
      })
    );
  }
  res.status(201).json(created);
});

// Importa uma gravação exportada do Recorder nativo do Chrome DevTools
// (F12 → Recorder → Export as JSON) — caminho alternativo pra gravar
// testes manualmente, sem depender do VcXsrv/codegen.
router.post("/import-devtools-recording", async (req, res) => {
  const { projectId, module, title, recordingJson } = req.body;
  if (!projectId || !title || !recordingJson) {
    return res.status(400).json({ error: "projectId, title e recordingJson são obrigatórios" });
  }

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  const { steps, automationScript } = parseDevToolsRecording(recordingJson, project?.baseUrl || undefined);

  const safety = validateAutomationScript(automationScript);
  if (!safety.ok) return res.status(400).json({ error: formatValidationError(safety) });

  const testCase = await prisma.testCase.create({
    data: {
      projectId,
      module: module || undefined,
      title,
      type: "FUNCTIONAL",
      priority: "MEDIUM",
      status: "READY",
      steps,
      automationScript,
      isAutomated: true,
      tags: ["gravado", "devtools"],
    },
  });

  res.status(201).json(testCase);
});

// Salva o caso de teste a partir dos passos/script já revisados (vieram
// do /stop acima, possivelmente editados pelo usuário antes de salvar).
router.post("/record/save", async (req, res) => {
  const { projectId, module, title, steps, automationScript, usedSkipLogin } = req.body;
  if (!projectId || !title || !steps || !automationScript) {
    return res.status(400).json({ error: "projectId, title, steps e automationScript são obrigatórios" });
  }

  // O script pode ter sido editado na tela de revisão — barra aqui, com uma
  // mensagem clara, em vez de só falhar na hora de executar.
  const safety = validateAutomationScript(automationScript);
  if (!safety.ok) return res.status(400).json({ error: formatValidationError(safety) });

  // "gravado" faz o sistema pular o login automático ao executar (porque
  // o script já tem os passos de login capturados) — EXCETO quando a
  // gravação pulou o login de propósito (usedSkipLogin), caso em que o
  // login automático continua necessário na hora de rodar de verdade.
  const tags = usedSkipLogin ? ["gravado", "auto-login"] : ["gravado"];

  const testCase = await prisma.testCase.create({
    data: {
      projectId,
      module: module || undefined,
      title,
      type: "FUNCTIONAL",
      priority: "MEDIUM",
      status: "READY",
      steps,
      automationScript,
      isAutomated: true,
      tags,
    },
  });

  res.status(201).json(testCase);
});

// Junta vários testes já automatizados num fluxo único de ponta a ponta, na
// ordem recebida. Cada script roda dentro de um bloco { } (variáveis
// isoladas) com um marcador de parte.
router.post("/compose", async (req, res) => {
  const { ids, title, module } = req.body;
  if (!Array.isArray(ids) || ids.length < 2 || !title) {
    return res.status(400).json({ error: "Escolha pelo menos 2 testes e informe um título." });
  }
  const found = await prisma.testCase.findMany({ where: { id: { in: ids } } });
  const byId = new Map(found.map((t: any) => [t.id, t]));
  const ordered = ids.map((id: string) => byId.get(id)).filter(Boolean) as any[];
  if (ordered.length !== ids.length) return res.status(404).json({ error: "Algum teste não foi encontrado." });
  if (new Set(ordered.map((t) => t.projectId)).size > 1) {
    return res.status(400).json({ error: "Os testes precisam ser do mesmo projeto." });
  }
  const missing = ordered.find((t) => !t.automationScript);
  if (missing) return res.status(400).json({ error: `"${missing.title}" ainda não tem script de automação.` });

  const blocks: string[] = [];
  const steps: { action: string; expected: string }[] = [];
  for (const t of ordered) {
    const safety = validateAutomationScript(t.automationScript);
    if (!safety.ok) return res.status(400).json({ error: `"${t.title}": ${formatValidationError(safety)}` });
    const label = String(t.title).replace(/[\r\n*/]+/g, " ").slice(0, 100);
    blocks.push(`// ===== Parte: ${label} =====\n{\n${t.automationScript}\n}`);
    steps.push({ action: `▶ Executar: ${t.title}`, expected: "Parte concluída" });
  }
  const needsLogin = (ordered[0].tags || []).includes("auto-login");
  const created = await prisma.testCase.create({
    data: {
      projectId: ordered[0].projectId,
      module: module || ordered[0].module || undefined,
      title,
      type: "FUNCTIONAL",
      priority: "MEDIUM",
      status: "READY",
      steps,
      automationScript: blocks.join("\n\n"),
      isAutomated: true,
      tags: needsLogin ? ["fluxo", "gravado", "auto-login"] : ["fluxo", "gravado"],
    },
  });
  res.status(201).json(created);
});

// Exporta os testes (todos os automatizados ou só os ids enviados) como projeto Playwright.
router.post("/export-project", async (req, res) => {
  const { projectId, ids, options } = req.body;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    const { buffer, fileName } = await buildProjectZip(projectId, { ids: Array.isArray(ids) ? ids : undefined, options });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível exportar." });
  }
});

router.get("/modules", async (req, res) => {
  const { projectId } = req.query;
  const rows = await prisma.testCase.findMany({
    where: {
      projectId: projectId ? String(projectId) : undefined,
      module: { not: null },
    },
    select: { module: true },
    distinct: ["module"],
  });
  res.json(rows.map((r: { module: string | null }) => r.module).filter(Boolean));
});

router.get("/:id", async (req, res) => {
  const testCase = await prisma.testCase.findUnique({
    where: { id: req.params.id },
    include: { executions: true, bugs: true },
  });
  if (!testCase) return res.status(404).json({ error: "Caso de teste não encontrado" });
  res.json(testCase);
});

router.put("/:id", async (req, res) => {
  const testCase = await prisma.testCase.update({
    where: { id: req.params.id },
    data: req.body,
  });
  res.json(testCase);
});

router.delete("/:id", async (req, res) => {
  await prisma.testCase.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

// registra uma execução (passou/falhou/etc.)
router.post("/:id/executions", async (req, res) => {
  const { status, notes, durationMs, evidenceUrl, executedBy } = req.body;
  const execution = await prisma.execution.create({
    data: {
      testCaseId: req.params.id,
      status, notes, durationMs, evidenceUrl, executedBy,
    },
  });
  res.status(201).json(execution);
});

// Agente Executor (1/2): gera o script Playwright a partir dos passos do caso de teste
router.post("/:id/generate-automation", async (req, res) => {
  const testCase = await prisma.testCase.findUnique({
    where: { id: req.params.id },
    include: { project: true },
  });
  if (!testCase) return res.status(404).json({ error: "Caso de teste não encontrado" });

  try {
    const script = await generateAutomationScript(
      { title: testCase.title, steps: testCase.steps, gherkin: testCase.gherkin, startPath: testCase.startPath },
      testCase.project.baseUrl || undefined
    );
    const updated = await prisma.testCase.update({
      where: { id: testCase.id },
      data: { automationScript: script, isAutomated: true },
    });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Agente Executor (2/2): enfileira a execução — roda em background pelo
// worker (execution.worker.ts), sem travar a requisição HTTP.
router.post("/:id/execute", async (req, res) => {
  const { live, videoMode, slowMo } = req.body;
  const testCase = await prisma.testCase.findUnique({ where: { id: req.params.id } });
  if (!testCase) return res.status(404).json({ error: "Caso de teste não encontrado" });
  if (!testCase.automationScript) {
    return res.status(400).json({
      error: "Este caso de teste ainda não tem script de automação. Gere a automação primeiro.",
    });
  }

  const execution = await prisma.execution.create({
    data: { testCaseId: testCase.id, status: "PENDING" },
  });

  await executionQueue.add("run", {
    executionId: execution.id,
    live: !!live,
    videoMode: typeof videoMode === "string" ? videoMode : undefined,
    slowMo: slowMo != null && !Number.isNaN(Number(slowMo)) ? Number(slowMo) : undefined,
  });

  res.status(202).json({ execution, live: !!live });
});

// Agente Visual: define o screenshot da última execução como novo baseline
// de comparação para este caso de teste.
router.post("/:id/set-baseline", async (req, res) => {
  const testCase = await prisma.testCase.findUnique({ where: { id: req.params.id } });
  if (!testCase) return res.status(404).json({ error: "Caso de teste não encontrado" });

  const lastExecution = await prisma.execution.findFirst({
    where: { testCaseId: testCase.id, evidenceUrl: { not: null } },
    orderBy: { executedAt: "desc" },
  });
  if (!lastExecution?.evidenceUrl) {
    return res.status(400).json({
      error: "Execute o teste ao menos uma vez (com sucesso na captura de tela) antes de definir o baseline.",
    });
  }

  const screenshotPath = path.join(
    __dirname,
    "..",
    "..",
    "uploads",
    lastExecution.evidenceUrl.replace(/^\/uploads\//, "")
  );

  const baselineUrl = saveBaseline(testCase.id, screenshotPath);

  const updated = await prisma.testCase.update({
    where: { id: testCase.id },
    data: { baselineScreenshotUrl: baselineUrl },
  });
  res.json(updated);
});

export default router;