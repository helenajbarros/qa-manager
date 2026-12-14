import { Router } from "express";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";

const router = Router();
router.use(authMiddleware);

router.get("/metrics", async (req, res) => {
  const { projectId } = req.query;
  const where = projectId ? { projectId: String(projectId) } : {};

  const returnedBugs = await prisma.bug.count({ where: { ...where, reopenCount: { gt: 0 } } });
  const [totalTestCases, totalBugs, bugsBySeverity, bugsByStatus, executions] =
    await Promise.all([
      prisma.testCase.count({ where }),
      prisma.bug.count({ where }),
      prisma.bug.groupBy({ by: ["severity"], where, _count: true }),
      prisma.bug.groupBy({ by: ["status"], where, _count: true }),
      prisma.execution.findMany({
        where: projectId ? { testCase: { projectId: String(projectId) } } : {},
        select: { status: true, executedAt: true },
        orderBy: { executedAt: "desc" },
        take: 200,
      }),
    ]);

  const automatedCount = await prisma.testCase.count({
    where: { ...where, isAutomated: true },
  });

  const passed = executions.filter((e: { status: string }) => e.status === "PASSED").length;
  const failed = executions.filter((e: { status: string }) => e.status === "FAILED").length;
  const passRate = executions.length ? Math.round((passed / executions.length) * 100) : 0;

  res.json({
    totalTestCases,
    totalBugs,
    returnedBugs,
    automationCoverage: totalTestCases
      ? Math.round((automatedCount / totalTestCases) * 100)
      : 0,
    bugsBySeverity,
    bugsByStatus,
    executionsSummary: { total: executions.length, passed, failed, passRate },
  });
});

export default router;
