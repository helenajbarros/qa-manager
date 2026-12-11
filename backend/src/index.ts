// Precisa vir ANTES de qualquer outro import: carrega o .env antes de os
// módulos (fila Redis, Prisma, JWT) lerem process.env.
import "dotenv/config";
import "express-async-errors"; // erros em handlers async viram resposta 500 em vez de a requisição ficar pendurada
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import path from "path";
import http from "http";

import authRoutes from "./routes/auth.routes";
import projectsRoutes from "./routes/projects.routes";
import testCasesRoutes from "./routes/testcases.routes";
import bugsRoutes from "./routes/bugs.routes";
import dashboardRoutes from "./routes/dashboard.routes";
import aiRoutes from "./routes/ai.routes";
import exploreRoutes from "./routes/explore.routes";
import executionsRoutes from "./routes/executions.routes";
import networkLogRoutes from "./routes/network-log.routes";
import integrationsRoutes from "./routes/integrations.routes";
import testDataRoutes from "./routes/testdata.routes";
import apiSpecRoutes from "./routes/api-spec.routes";
import jwt from "jsonwebtoken";
import { withAIUser } from "./services/ai-usage.service";
import usersRoutes from "./routes/users.routes";
import { denyReason } from "./middleware/roles";
import settingsRoutes from "./routes/settings.routes";
import { applyAISettings } from "./services/ai-settings.service";
import autopilotRoutes, { autopilotHookRouter } from "./routes/autopilot.routes";
import { startScheduler } from "./services/autopilot-scheduler.service";
import { migrateLegacyLogins } from "./services/test-data.service";
import { failStaleRuns } from "./services/autopilot.service";
import { hasAIProvider } from "./services/ai-provider";
import { prisma } from "./config/db";
import { setupLiveStreamServer } from "./services/live-stream.service";

// Inicia os workers da fila (Redis + BullMQ) no mesmo processo do backend.
// Ver comentário em src/config/queue.ts sobre como separar isso em
// serviços próprios quando o volume justificar.
import "./workers/execution.worker";
import "./workers/exploration.worker";

// Sem segredo JWT forte, qualquer um consegue forjar um token de admin.
const PLACEHOLDER_SECRETS = ["", "troque_isso_por_um_segredo_forte", "changeme"];
if (PLACEHOLDER_SECRETS.includes(process.env.JWT_SECRET || "")) {
  const msg = "JWT_SECRET não definido (ou ainda com o valor de exemplo). Defina um segredo forte no .env.";
  if (process.env.NODE_ENV === "production") {
    console.error(`[SEGURANÇA] ${msg}`);
    process.exit(1);
  }
  console.warn(`[SEGURANÇA] ${msg}`);
}

// Rede de segurança: um erro não tratado em QUALQUER parte do sistema
// (ex: um processo filho que falha ao iniciar, uma promise rejeitada sem
// .catch) mata o processo Node inteiro por padrão — derrubando login,
// execuções, tudo junto. Aqui só logamos e seguimos rodando, em vez de
// deixar isso acontecer de novo.
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException] Isso não deveria ter acontecido — reporte isso:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection] Isso não deveria ter acontecido — reporte isso:", reason);
});

const app = express();
app.disable("x-powered-by");
// FRONTEND_URL (ex.: https://meu-qa.com) restringe quem pode chamar a API do
// navegador. Sem ela, qualquer origem é aceita (ok para desenvolvimento local).
const allowedOrigins = (process.env.FRONTEND_URL || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
app.use(
  cors({
    origin(origin, cb) {
      // sem Origin (curl, Swagger no mesmo host) ou sem restrição configurada: libera
      if (!origin || allowedOrigins.length === 0) return cb(null, true);
      // localhost/127.0.0.1 em qualquer porta sempre liberado — evita o erro clássico de
      // um FRONTEND_URL de produção esquecido no .env travar o app local
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true);
      return cb(null, allowedOrigins.includes(origin));
    },
  })
);
app.use(express.json({ limit: "10mb" }));

app.get("/health", async (_req, res) => {
  // "db" mostra se o backend realmente consegue falar com o Postgres — a
  // causa mais comum de "não consigo criar projeto" é o banco fora do ar.
  let db: "ok" | "erro" = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = "erro";
  }
  res.status(db === "ok" ? 200 : 503).json({ status: db === "ok" ? "ok" : "degradado", db, aiEnabled: hasAIProvider() });
});

// Evidências (screenshots) geradas pelo Agente Executor
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads"), { dotfiles: "deny" }));

// quem está chamando: a contagem de uso da IA é por pessoa (vale também para a rodada que segue em segundo plano)
app.use((req, _res, next) => {
  let userId: string | undefined;
  let role: string | undefined;
  try {
    const h = req.headers.authorization;
    if (h) {
      const pl = jwt.verify(h.replace("Bearer ", ""), process.env.JWT_SECRET as string) as { sub: string; role?: string };
      userId = pl.sub; role = pl.role;
    }
  } catch { /* sem token válido: a rota de cada área responde 401 */ }
  // perfis só de leitura / analista de QA: bloqueia o que não é permitido ao perfil (token válido apenas)
  if (userId) {
    const why = denyReason(role, req.method, req.path, req.body);
    if (why) return _res.status(403).json({ error: why });
  }
  withAIUser(userId, next);
});

app.use("/auth", authRoutes);
app.use("/projects", projectsRoutes);
app.use("/test-cases", testCasesRoutes);
app.use("/bugs", bugsRoutes);
app.use("/dashboard", dashboardRoutes);
app.use("/ai", aiRoutes);
app.use("/explore", exploreRoutes);
app.use("/executions", executionsRoutes);
app.use("/network-logs", networkLogRoutes);
app.use("/integrations", integrationsRoutes);
app.use("/test-data", testDataRoutes);
app.use("/settings", settingsRoutes);
app.use("/users", usersRoutes);
app.use("/autopilot", autopilotRoutes);
app.use("/api-spec", apiSpecRoutes);
app.use("/hooks/autopilot", rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false }), autopilotHookRouter);

// Último middleware: qualquer erro não tratado nas rotas chega aqui.
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[erro não tratado]", err);
  if (res.headersSent) return;
  res.status(500).json({ error: "Erro interno do servidor" });
});

const PORT = process.env.PORT || 3333;
// Servidor HTTP criado explicitamente (em vez de app.listen direto) pra
// poder anexar o WebSocket do "ver ao vivo" na MESMA porta — sem isso,
// precisaria de uma porta extra só pra transmissão.
const server = http.createServer(app);
setupLiveStreamServer(server);
server.listen(PORT, () => {
  applyAISettings();
  failStaleRuns();
  migrateLegacyLogins().catch((err) => console.warn("[migração] login antigo não migrado:", err?.message));
  startScheduler();
  console.log(`QA Autopilot backend rodando em http://localhost:${PORT}`);
});