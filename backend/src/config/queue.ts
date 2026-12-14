import { Queue } from "bullmq";
import IORedis from "ioredis";

/**
 * Fila de jobs (Redis + BullMQ) — fecha o item pendente do roadmap V1/V3:
 * execuções de teste e sessões de exploração agora rodam em background,
 * sem travar a requisição HTTP nem a aba do usuário enquanto o browser
 * headless roda.
 *
 * Os workers (execution.worker.ts e exploration.worker.ts) rodam
 * embutidos no mesmo processo do backend, por simplicidade neste MVP.
 * Para escalar de verdade, mova os workers pra um serviço separado no
 * docker-compose (mesma imagem do backend, comando diferente) e ajuste
 * a concorrência por serviço.
 */
export const connection = new IORedis(process.env.REDIS_URL || "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});

export const executionQueue = new Queue("test-execution", { connection });
export const explorationQueue = new Queue("exploration", { connection });
