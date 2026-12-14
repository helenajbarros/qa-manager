import { Worker } from "bullmq";
import { connection } from "../config/queue";
import { processExecution } from "../services/execution-orchestrator.service";
import { prisma } from "../config/db";

export const executionWorker = new Worker(
  "test-execution",
  async (job) => {
    await processExecution(job.data.executionId, job.data.live, {
      videoMode: job.data.videoMode,
      slowMo: job.data.slowMo,
      profile: job.data.profile,
      noWrites: job.data.noWrites,
    });
  },
  { connection, concurrency: Math.min(6, Math.max(1, Number(process.env.EXECUTION_CONCURRENCY) || 2)) }
);

executionWorker.on("failed", async (job, err) => {
  if (!job) return;
  console.error(`[execution.worker] job ${job.id} falhou:`, err.message);
  await prisma.execution
    .update({
      where: { id: job.data.executionId },
      data: { status: "BLOCKED", notes: `Erro interno na fila de execução: ${err.message}` },
    })
    .catch(() => {
      // se nem isso funcionar, não há muito mais a fazer além de logar
    });
});