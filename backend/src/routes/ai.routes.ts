import { Router } from "express";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { generateTestCasesFromRequirement } from "../services/ai.service";

const router = Router();
router.use(authMiddleware);

// Agente QA: gera casos de teste a partir de um texto de requisito
// e opcionalmente já salva no projeto.
router.post("/generate-test-cases", async (req, res) => {
  const { requirementText, projectId, module, save } = req.body;
  if (!requirementText) {
    return res.status(400).json({ error: "requirementText é obrigatório" });
  }

  try {
    const generated = await generateTestCasesFromRequirement(requirementText);

    if (save && projectId) {
      const created = await prisma.$transaction(
        generated.map((tc) =>
          prisma.testCase.create({
            data: {
              projectId,
              module: module || undefined,
              title: tc.title,
              type: tc.type as any,
              priority: tc.priority as any,
              preconditions: tc.preconditions,
              steps: tc.steps,
              gherkin: tc.gherkin,
              tags: tc.tags,
              status: "DRAFT",
            },
          })
        )
      );
      return res.json({ saved: true, testCases: created });
    }

    res.json({ saved: false, testCases: generated });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;