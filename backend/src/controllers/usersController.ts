import * as autopilotSvc from "../services/autopilotAccessService";
import { query, execute } from "../database/connection";
import type { Response, NextFunction } from "express";
import type { AuthRequest } from "../types/index";
import * as svc from "../services/usersService";
import * as r   from "../utils/response";
import { mailEnabled, resetConfigured, sendMail } from "../services/mailService";

export const login = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password } = req.body;
    if (!email || !password) { r.badRequest(res, "email e password obrigatórios"); return; }
    const result = await svc.login(email, password);
    if (!result) { res.status(401).json({ success: false, error: "Credenciais inválidas" }); return; }
    r.ok(res, result);
  } catch(e){next(e);}
};

export const me = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const u = await svc.findById(req.user!.id);
    u ? r.ok(res, u) : r.notFound(res, "Usuário");
  } catch(e){next(e);}
};

export const index = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { role, id } = req.user!;
    const project_id = req.query.project_id ? Number(req.query.project_id) : null;

    if (project_id) {
      // Sempre filtra por projeto quando project_id enviado — Admin ou não
      const rows = await query(
        `SELECT DISTINCT u.* FROM users u
         JOIN user_projects up ON up.user_id = u.id
         WHERE up.project_id = $1
         ORDER BY u.name`, [project_id]
      );
      // Admins sempre aparecem mesmo sem vínculo explícito
      const admins = await query(
        `SELECT * FROM users WHERE role = 'admin' ORDER BY name`
      );
      // Merge: admins + usuários do projeto (sem duplicatas)
      const projectIds = new Set((rows as any[]).map((u: any) => u.id));
      const merged = [...(rows as any[])];
      (admins as any[]).forEach((a: any) => {
        if (!projectIds.has(a.id)) merged.push(a);
      });
      merged.sort((a: any, b: any) => a.name.localeCompare(b.name));
      r.ok(res, merged);
    } else {
      // Sem projeto — Admin vê todos, Gerente vê os que criou
      if (role === "admin") {
        r.ok(res, await svc.findAll());
      } else {
        const users = await svc.findByCreator(id) as any[];
        r.ok(res, users.filter((u: any) => u.role !== "admin"));
      }
    }
  } catch(e){next(e);}
};

export const show = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const u = await svc.findById(req.params.id) as any;
    if (!u) { r.notFound(res, "Usuário"); return; }
    if (req.user!.role !== "admin") {
      if (u.role === "admin") { res.status(403).json({ success: false, error: "Acesso negado" }); return; }
      if (String(req.params.id) !== String(req.user!.id) && String(u.created_by_id) !== String(req.user!.id)) {
        res.status(403).json({ success: false, error: "Acesso negado" }); return;
      }
    }
    r.ok(res, u);
  } catch(e){next(e);}
};

export const store = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) { r.badRequest(res, "name, email e password obrigatórios"); return; }
    if (req.user!.role !== "admin" && req.body.role === "admin") {
      res.status(403).json({ success: false, error: "Gerentes nao podem criar usuarios Admin" }); return;
    }
    r.created(res, await svc.create({ ...req.body, created_by_id: req.user!.id }));
  } catch(e){next(e);}
};

export const update = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const u = await svc.findById(req.params.id) as any;
    if (!u) { r.notFound(res, "Usuário"); return; }
    if (req.user!.role !== "admin") {
      if (u.role === "admin") { res.status(403).json({ success: false, error: "Acesso negado" }); return; }
      if (String(req.params.id) !== String(req.user!.id) && String(u.created_by_id) !== String(req.user!.id)) {
        res.status(403).json({ success: false, error: "Acesso negado" }); return;
      }
      if (req.body.role === "admin") { res.status(403).json({ success: false, error: "Gerentes nao podem atribuir perfil Admin" }); return; }
    }
    r.ok(res, await svc.update(req.params.id, req.body));
  } catch(e){next(e);}
};

export const destroy = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (String(req.params.id) === String(req.user!.id)) { r.badRequest(res, "Nao pode excluir a si mesmo"); return; }
    const u = await svc.findById(req.params.id) as any;
    if (!u) { r.notFound(res, "Usuário"); return; }
    if (req.user!.role !== "admin") {
      if (u.role === "admin") { res.status(403).json({ success: false, error: "Acesso negado" }); return; }
      if (String(u.created_by_id) !== String(req.user!.id)) { res.status(403).json({ success: false, error: "Acesso negado" }); return; }
    }
    const x = await svc.remove(req.params.id);
    (x as any).changes === 0 ? r.notFound(res, "Usuário") : r.noContent(res);
  } catch(e){next(e);}
};

export const mentions = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const rows = await svc.findAllForMentions();
    res.json({ success: true, data: rows });
  } catch(e){next(e);}
};

export const getProjects = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const rows = await query<{project_id: number}>('SELECT project_id FROM user_projects WHERE user_id = $1', [req.params.id]);
    r.ok(res, rows.map(row => row.project_id));
  } catch(e){next(e);}
};

export const saveProjects = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { project_ids } = req.body;
    await execute('DELETE FROM user_projects WHERE user_id = $1', [req.params.id]);
    for (const pid of (project_ids || [])) {
      await execute('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.params.id, pid]);
    }
    r.ok(res, { saved: true });
  } catch(e){next(e);}
};

// ---- Recuperação de senha e e-mail ----------------------------------------------------------
const GENERIC_FORGOT = "Se o e-mail estiver cadastrado, enviamos um link para redefinir a senha. Ele vale por 30 minutos.";

export const forgotPassword = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const email = String(req.body?.email || "").trim();
    if (!email) { r.badRequest(res, "Informe o e-mail"); return; }
    if (!resetConfigured()) {
      res.status(503).json({ success: false, error: "A recuperação de senha por e-mail ainda não está ligada neste servidor. Peça ao administrador para redefinir a sua senha." });
      return;
    }
    // Responde já e envia em segundo plano: o SMTP pode levar vários segundos, e esperar por ele
    // deixava a tela em "Enviando..." e ainda revelava (pelo tempo) quais e-mails têm conta.
    svc.requestPasswordReset(email).catch((e) => console.error("[mail] pedido de redefinição falhou:", (e as Error).message));
    res.json({ success: true, message: GENERIC_FORGOT });
  } catch (e) { next(e); }
};

export const resetPassword = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await svc.resetPassword(String(req.body?.token || ""), String(req.body?.password || ""));
    if (result === "invalid") { res.status(400).json({ success: false, error: "Este link não vale mais (já foi usado ou venceu). Peça um novo em \"Esqueci minha senha\"." }); return; }
    if (result === "weak")    { res.status(400).json({ success: false, error: "A senha precisa ter pelo menos 8 caracteres." }); return; }
    res.json({ success: true, message: "Senha alterada. Entre com a nova senha." });
  } catch (e) { next(e); }
};

export const setAutopilotAccess = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const u = await svc.findById(req.params.id) as any;
    if (!u) { r.notFound(res, "Usuário"); return; }
    const enabled = req.body?.enabled === true;
    await autopilotSvc.setAccess(u.id, enabled);
    r.ok(res, await svc.findById(u.id));
  } catch (e) { next(e); }
};

export const mailStatus = async (_req: AuthRequest, res: Response): Promise<void> => {
  r.ok(res, { enabled: mailEnabled(), resetEnabled: resetConfigured(), from: mailEnabled() ? String(process.env.SMTP_FROM || "") : null });
};

export const mailTest = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!mailEnabled()) { res.status(400).json({ success: false, error: "O envio de e-mail não está configurado (veja EMAIL.md)." }); return; }
    const me: any = await svc.findById(req.user!.id);
    const ok = await sendMail({ to: me.email, subject: "QA Manager: teste de e-mail", text: "Se você recebeu este e-mail, o envio do QA Manager está funcionando." });
    if (!ok) { res.status(502).json({ success: false, error: "Não consegui enviar. Confira as variáveis SMTP_* e veja o log do servidor." }); return; }
    r.ok(res, { sentTo: me.email });
  } catch (e) { next(e); }
};

export const setMyNotifications = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (typeof req.body?.email !== "boolean") { r.badRequest(res, "email deve ser true ou false"); return; }
    await svc.setNotifyEmail(req.user!.id, req.body.email);
    r.ok(res, { notify_email: req.body.email });
  } catch (e) { next(e); }
};
