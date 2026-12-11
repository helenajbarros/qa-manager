import { Router } from "express";
import { authenticate, requireAdmin, requireAdminOrManager } from "../middlewares/auth";
import * as help from "../services/helpChatService";
import * as pk from "../services/projectKnowledgeService";
import * as settings from "../services/helpSettingsService";

const router = Router();
const who = (req: any) => req.user as { id: number; role: string };

router.get("/status", authenticate, (req, res) => {
  res.json({ success: true, data: { ai: help.aiEnabled(), limit: help.dailyLimit(), remaining: help.remaining(who(req).id) } });
});

router.post("/ask", authenticate, async (req, res, next) => {
  try {
    const q = help.cleanQuestion((req.body as any)?.question);
    if (!q) { res.status(400).json({ success: false, error: `Escreva uma pergunta de até ${help.MAX_QUESTION} caracteres.` }); return; }
    const u = who(req);
    let project: help.ProjectOpts | undefined;
    const rawPid = (req.body as any)?.project_id;
    if (rawPid !== undefined && rawPid !== null && rawPid !== "") {
      const pid = Number(rawPid);
      // o conhecimento do projeto só vale para quem tem acesso a ele
      if (!(await pk.canAccessProject(u.id, u.role, pid))) { res.status(403).json({ success: false, error: "Sem acesso a este projeto." }); return; }
      project = { ctx: await pk.buildContext(pid), aiAllowed: await settings.projectDataToAi() };
    }
    res.json({ success: true, data: await help.ask(u.id, q, project) });
  } catch (e) { next(e); }
});

// interruptor do admin
router.get("/settings", authenticate, requireAdmin, async (_req, res, next) => {
  try { res.json({ success: true, data: { project_data_to_ai: await settings.projectDataToAi(), ai: help.aiEnabled() } }); } catch (e) { next(e); }
});
router.put("/settings", authenticate, requireAdmin, async (req, res, next) => {
  try {
    await settings.setProjectDataToAi((req.body as any)?.project_data_to_ai === true);
    res.json({ success: true, data: { project_data_to_ai: await settings.projectDataToAi(), ai: help.aiEnabled() } });
  } catch (e) { next(e); }
});

// conhecimento do projeto (ex.: entendimento do sistema enviado pelo Autopilot)
router.get("/projects/:id/knowledge", authenticate, async (req, res, next) => {
  try {
    const u = who(req), pid = Number(req.params.id);
    if (!(await pk.canAccessProject(u.id, u.role, pid))) { res.status(403).json({ success: false, error: "Sem acesso a este projeto." }); return; }
    res.json({ success: true, data: await pk.list(pid) });
  } catch (e) { next(e); }
});
router.put("/projects/:id/knowledge", authenticate, requireAdminOrManager, async (req, res, next) => {
  try {
    const u = who(req), pid = Number(req.params.id);
    if (!(await pk.canAccessProject(u.id, u.role, pid))) { res.status(403).json({ success: false, error: "Sem acesso a este projeto." }); return; }
    const v = pk.validateKnowledge(req.body as any);
    if (typeof v === "string") { res.status(400).json({ success: false, error: v }); return; }
    await pk.upsert(pid, v);
    res.json({ success: true, data: { saved: v.title } });
  } catch (e) { next(e); }
});

export default router;
