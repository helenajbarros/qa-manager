import { Router } from "express";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { saveClickup, removeClickup, clickupStatus, listClickupLists, sendBugsToClickup } from "../services/clickup.service";
import { getAutoTag } from "../services/own-data";

const router = Router();
router.use(authMiddleware);

const VALID_PROVIDERS = ["github", "jira", "slack"];

function maskConfig(provider: string, config: any) {
  if (provider === "github") return { owner: config.owner, repo: config.repo, token: config.token ? "••••••••" : "" };
  if (provider === "jira") {
    return {
      baseUrl: config.baseUrl,
      email: config.email,
      projectKey: config.projectKey,
      apiToken: config.apiToken ? "••••••••" : "",
    };
  }
  if (provider === "slack") {
    return { webhookUrl: config.webhookUrl ? `••••••••${String(config.webhookUrl).slice(-6)}` : "" };
  }
  return {};
}

// ---- ClickUp: bug → task (só manual, com confirmação na tela) ----
const cuFail = (res: any, err: any) => res.status(400).json({ error: String(err?.message || err || "Erro no ClickUp").slice(0, 300) });
router.get("/clickup/status", async (req, res) => {
  try { res.json(await clickupStatus(String(req.query.projectId || ""))); } catch (e) { cuFail(res, e); }
});
router.put("/clickup/config", async (req, res) => {
  try {
    const { projectId, token, listId, listName, listPath } = req.body || {};
    if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
    await saveClickup(String(projectId), { token, listId, listName, listPath });
    res.json(await clickupStatus(String(projectId)));
  } catch (e) { cuFail(res, e); }
});
router.delete("/clickup/config", async (req, res) => {
  try { await removeClickup(String(req.query.projectId || "")); res.json({ ok: true }); } catch (e) { cuFail(res, e); }
});
router.get("/clickup/lists", async (req, res) => {
  try { res.json(await listClickupLists(String(req.query.projectId || ""))); } catch (e) { cuFail(res, e); }
});
router.post("/clickup/send", async (req, res) => {
  try {
    const { projectId, bugIds } = req.body || {};
    if (!projectId || !Array.isArray(bugIds) || !bugIds.length) return res.status(400).json({ error: "Escolha pelo menos um bug." });
    res.json(await sendBugsToClickup(String(projectId), bugIds.map(String), getAutoTag()));
  } catch (e) { cuFail(res, e); }
});

router.get("/", async (req, res) => {
  const { projectId } = req.query;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });

  const integrations = await prisma.integration.findMany({ where: { projectId: String(projectId) } });
  res.json(
    integrations.map((i: { id: string; provider: string; config: any }) => ({
      id: i.id,
      provider: i.provider,
      config: maskConfig(i.provider, i.config),
    }))
  );
});

// Cria ou atualiza (upsert por projeto+provider) a configuração de uma integração.
router.post("/", async (req, res) => {
  const { projectId, provider, config } = req.body;
  if (!projectId || !provider || !config) {
    return res.status(400).json({ error: "projectId, provider e config são obrigatórios" });
  }
  if (!VALID_PROVIDERS.includes(provider)) {
    return res.status(400).json({ error: `provider inválido. Use um de: ${VALID_PROVIDERS.join(", ")}` });
  }

  const existing = await prisma.integration.findFirst({ where: { projectId, provider } });
  const integration = existing
    ? await prisma.integration.update({ where: { id: existing.id }, data: { config } })
    : await prisma.integration.create({ data: { projectId, provider, config } });

  res.status(201).json({ id: integration.id, provider: integration.provider });
});

router.delete("/:id", async (req, res) => {
  await prisma.integration.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;
