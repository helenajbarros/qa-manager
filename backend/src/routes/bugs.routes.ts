import { Router } from "express";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { syncBugToIntegrations } from "../services/integrations.service";
import { exportToPdf, exportToDocx } from "../services/export.service";
import { buildBugReportMarkdown, buildBugReportCsv } from "../services/bug-report.service";
import { buildInvestigationNote } from "../services/investigation-note";

const router = Router();
router.use(authMiddleware);

router.get("/", async (req, res) => {
  const { projectId, status, module, limit, offset, returned } = req.query;

  const where: any = {
    projectId: projectId ? String(projectId) : undefined,
    status: status ? (String(status) as any) : undefined,
  };
  if (returned === "1") where.reopenCount = { gt: 0 };
  if (module) {
    where.testCase = module === "__none__" ? null : { module: String(module) };
  }

  const take = limit ? Number(limit) : 20;
  const skip = offset ? Number(offset) : 0;

  const [bugs, total] = await Promise.all([
    prisma.bug.findMany({
      where,
      include: {
        reporter: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        testCase: { select: { id: true, title: true, steps: true, module: true } },
      },
      orderBy: { createdAt: "desc" },
      take,
      skip,
    }),
    prisma.bug.count({ where }),
  ]);

  res.json({ bugs, total });
});

// Relatório de bugs pra download (PDF, DOCX ou CSV) — dados reais do
// projeto, sem passar por IA (não faz sentido um relatório de bugs correr
// risco de invenção de texto).
router.get("/export", async (req, res) => {
  const { projectId, format } = req.query;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });

  const project = await prisma.project.findUnique({ where: { id: String(projectId) } });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });

  const bugs = await prisma.bug.findMany({
    where: { projectId: String(projectId) },
    orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
    include: { testCase: { select: { title: true, steps: true, module: true } } },
  });

  const safeName = project.name.toLowerCase().replace(/\s+/g, "-");
  const serverBaseUrl = `${req.protocol}://${req.get("host")}`;

  try {
    if (format === "csv") {
      const csv = buildBugReportCsv(bugs, serverBaseUrl);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="relatorio-bugs-${safeName}.csv"`);
      return res.send(csv);
    }

    const title = `Relatório de Bugs — ${project.name}`;
    const markdown = buildBugReportMarkdown(project.name, bugs, serverBaseUrl);

    let buffer: Buffer;
    let contentType: string;
    let ext: string;

    if (format === "pdf") {
      buffer = await exportToPdf(title, markdown);
      contentType = "application/pdf";
      ext = "pdf";
    } else if (format === "docx") {
      buffer = await exportToDocx(title, markdown);
      contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      ext = "docx";
    } else {
      return res.status(400).json({ error: "O parâmetro format deve ser pdf, docx ou csv" });
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="relatorio-bugs-${safeName}.${ext}"`);
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/", async (req: any, res) => {
  const {
    projectId, title, description, stepsToReproduce,
    expectedResult, actualResult, environment,
    priority, severity, evidenceUrls, testCaseId, assigneeId,
  } = req.body;

  if (!projectId || !title || !description) {
    return res.status(400).json({ error: "projectId, title e description são obrigatórios" });
  }

  const bug = await prisma.bug.create({
    data: {
      projectId, title, description, stepsToReproduce,
      expectedResult, actualResult, environment,
      priority, severity, evidenceUrls: evidenceUrls || [],
      testCaseId, assigneeId,
      reporterId: req.userId,
    },
  });

  // Roda em background — não atrasa a resposta pro usuário nem derruba a
  // criação do bug se alguma integração falhar.
  syncBugToIntegrations(projectId, bug.id, {
    title, description,
    severity: severity || "MINOR",
    priority: priority || "MEDIUM",
  }).catch(() => {});

  res.status(201).json(bug);
});

router.put("/:id", async (req, res) => {
  const bug = await prisma.bug.update({
    where: { id: req.params.id },
    data: req.body,
  });
  res.json(bug);
});

// Rascunho da nota de investigação (texto Markdown) com o que o robô mediu na tela. Serve para qualquer sistema de chamados.
router.get("/:id/investigation-note", async (req, res) => {
  const bug: any = await prisma.bug.findUnique({ where: { id: req.params.id }, include: { testCase: { select: { title: true } } } });
  if (!bug) return res.status(404).json({ error: "Bug não encontrado" });
  const measure = bug.investigationData && typeof bug.investigationData === "object" ? bug.investigationData.measure || null : null;
  const markdown = buildInvestigationNote({ bug, testTitle: bug.testCase?.title, measure });
  res.json({ markdown, hasMeasure: !!measure, hasDecoded: !!(measure && measure.decoded && measure.decoded.length) });
});

router.delete("/:id", async (req, res) => {
  await prisma.bug.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;