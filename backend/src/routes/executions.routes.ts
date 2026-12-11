import { Router } from "express";
import path from "path";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { generateAutomationScript } from "../services/ai.service";
import { saveBaseline } from "../services/visual.service";
import { executionQueue } from "../config/queue";
import { parseTestPlanDocument, buildE2ECase } from "../services/testplan-import.service";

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

  await executionQueue.add("run", { executionId: execution.id });

  res.status(202).json({ execution });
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