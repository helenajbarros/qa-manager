import { Router } from "express";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { explorationQueue } from "../config/queue";

const router = Router();
router.use(authMiddleware);

// Agente Exploratório: enfileira uma sessão de exploração autônoma a
// partir da URL base do projeto (ou de uma startUrl específica). Roda em
// background pelo worker (exploration.worker.ts) — não trava a requisição.
router.post("/", async (req, res) => {
  const { projectId, startUrl, maxPages, interactWithForms } = req.body;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });

  const url = startUrl || project.baseUrl;
  if (!url) {
    return res.status(400).json({
      error: "Defina a URL base do projeto (na tela de Projetos) ou informe uma startUrl.",
    });
  }

  const session = await prisma.exploratorySession.create({
    data: {
      projectId,
      startUrl: url,
      maxPages: maxPages || 8,
      interactWithForms: !!interactWithForms,
      status: "RUNNING",
    },
  });

  await explorationQueue.add("run", { sessionId: session.id });

  res.status(202).json(session);
});

router.get("/", async (req, res) => {
  const { projectId } = req.query;
  const sessions = await prisma.exploratorySession.findMany({
    where: projectId ? { projectId: String(projectId) } : undefined,
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { pages: true } } },
  });
  res.json(sessions);
});

router.get("/:id", async (req, res) => {
  const session = await prisma.exploratorySession.findUnique({
    where: { id: req.params.id },
    include: { pages: true },
  });
  if (!session) return res.status(404).json({ error: "Sessão não encontrada" });
  res.json(session);
});

export default router;
