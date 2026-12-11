import { Router, Response, NextFunction } from "express";
import { authenticate, requireAdmin } from "../middlewares/auth";
import * as users from "../services/usersService";
import * as svc from "../services/autopilotAccessService";

interface Req { user?: { id: number; role: string }; body?: any }

const router = Router();

/** Só admin e quem o admin liberou. Confere no banco a cada chamada (não confia no token). */
async function requireAutopilot(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const u = await users.findById((req as Req).user!.id);
    if (!svc.canUseAutopilot(u)) { res.status(403).json({ success: false, error: "Você não tem acesso ao Autopilot. Peça ao administrador." }); return; }
    next();
  } catch (e) { next(e); }
}

router.get("/config", authenticate, requireAutopilot, async (_req, res, next) => {
  try { res.json({ success: true, data: { url: await svc.getUrl() } }); } catch (e) { next(e); }
});

router.put("/config", authenticate, requireAdmin, async (req, res, next) => {
  try {
    const url = svc.normalizeAutopilotUrl((req as Req).body?.url);
    if (url === null) { res.status(400).json({ success: false, error: "Endereço inválido. Use um endereço http ou https." }); return; }
    await svc.setUrl(url);
    res.json({ success: true, data: { url } });
  } catch (e) { next(e); }
});

export default router;
