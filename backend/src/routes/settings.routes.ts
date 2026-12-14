import { Router, Response, NextFunction } from "express";
import { authMiddleware, AuthRequest } from "../middleware/auth";
import { prisma } from "../config/db";
import { aiSettingsStatus, saveAISettings, clearAIKey, looksLikeApiKey, testAIKey } from "../services/ai-settings.service";
import { setAIEnabled } from "../services/ai-switch";
import { usageReport, setLimits, SYSTEM_USER, spendReport, setBilling } from "../services/ai-usage.service";

const router = Router();
router.use(authMiddleware);

/** Só administradores veem e mexem na chave, nos limites e no uso. */
function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.userRole !== "ADMIN") return res.status(403).json({ error: "Só administradores podem alterar a configuração da IA." });
  next();
}

router.get("/ai", (req: AuthRequest, res) => {
  const st = aiSettingsStatus();
  const isAdmin = req.userRole === "ADMIN";
  // quem não é admin só fica sabendo se a IA está ligada
  res.json(isAdmin ? { ...st, isAdmin, role: req.userRole } : { role: req.userRole, configured: st.configured && st.enabled, isAdmin, editable: false, source: null, last4: null, model: "", defaultModel: "" });
});

router.put("/ai", requireAdmin, (req, res) => {
  const { apiKey, model } = req.body || {};
  if (!aiSettingsStatus().editable) return res.status(409).json({ error: "A chave vem do arquivo .env; para trocar, edite o .env." });
  if (apiKey !== undefined && apiKey !== "" && !looksLikeApiKey(String(apiKey))) return res.status(400).json({ error: "Isso não parece uma chave da Anthropic (começa com sk-ant-). Confira se copiou inteira, sem espaços." });
  saveAISettings({ apiKey: apiKey ? String(apiKey) : undefined, model: typeof model === "string" ? model : undefined });
  res.json({ ...aiSettingsStatus(), isAdmin: true });
});

router.put("/ai/enabled", requireAdmin, (req, res) => {
  setAIEnabled(req.body?.enabled !== false);
  res.json({ ...aiSettingsStatus(), isAdmin: true });
});

router.delete("/ai", requireAdmin, (_req, res) => {
  if (!aiSettingsStatus().editable) return res.status(409).json({ error: "A chave vem do arquivo .env." });
  clearAIKey();
  res.json({ ...aiSettingsStatus(), isAdmin: true });
});

router.post("/ai/test", requireAdmin, async (_req, res) => res.json(await testAIKey()));

/** Uso dos últimos 7 dias por pessoa + limites diários. */
router.get("/ai/usage", requireAdmin, async (_req, res) => {
  const rep = usageReport();
  const ids = [...new Set(rep.days.flatMap((d) => d.users.map((u) => u.userId)).filter((id) => id !== SYSTEM_USER))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }).catch(() => []) : [];
  const nameOf = new Map((users as any[]).map((u) => [u.id, u.name || u.email]));
  res.json({ ...rep, days: rep.days.map((d) => ({ ...d, users: d.users.map((u) => ({ ...u, name: u.userId === SYSTEM_USER ? "Sistema (agendado/webhook)" : nameOf.get(u.userId) || "Usuário removido" })) })) });
});

router.get("/ai/spend", requireAdmin, (_req, res) => res.json(spendReport()));
router.put("/ai/billing", requireAdmin, (req, res) => {
  const { priceIn, priceOut, credit, since } = req.body || {};
  const ok = (v: unknown) => v === undefined || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100000);
  if (!ok(priceIn) || !ok(priceOut) || !ok(credit)) return res.status(400).json({ error: "Informe valores numéricos válidos (0 ou mais)." });
  if (since !== undefined && since !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(String(since))) return res.status(400).json({ error: "Data inválida." });
  res.json(setBilling({ ...(priceIn !== undefined ? { priceIn: Number(priceIn) } : {}), ...(priceOut !== undefined ? { priceOut: Number(priceOut) } : {}), ...(credit !== undefined ? { credit: Number(credit) } : {}), ...(since !== undefined ? { since: String(since) } : {}) }));
});

router.put("/ai/limits", requireAdmin, (req, res) => {
  const { dailyPerUser, dailyTotal } = req.body || {};
  const ok = (v: unknown) => v === undefined || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1_000_000);
  if (!ok(dailyPerUser) || !ok(dailyTotal)) return res.status(400).json({ error: "Informe números de 0 a 1.000.000 (0 = sem limite)." });
  res.json(setLimits({ ...(dailyPerUser !== undefined ? { dailyPerUser: Number(dailyPerUser) } : {}), ...(dailyTotal !== undefined ? { dailyTotal: Number(dailyTotal) } : {}) }));
});

export default router;
