import { Worker } from "bullmq";
import { connection } from "../config/queue";
import { processExploration } from "../services/exploration-orchestrator.service";

export const explorationWorker = new Worker(
  "exploration",
  async (job) => {
    await processExploration(job.data.sessionId);
  },
  { connection, concurrency: 1 }
);

explorationWorker.on("failed", (job, err) => {
  if (!job) return;
  // processExploration já marca a sessão como FAILED antes de relançar o
  // erro, então aqui só precisamos logar pra observabilidade.
  console.error(`[exploration.worker] job ${job.id} falhou:`, err.message);
});
