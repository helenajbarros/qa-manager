import { Router, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { authMiddleware, AuthRequest } from "../middleware/auth";
import { prisma } from "../config/db";
import { ROLE_LABEL, ROLE_SUMMARY, isRoleName } from "../middleware/roles";

const router = Router();
router.use(authMiddleware);

const MIN_PASSWORD = 8;
function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.userRole !== "ADMIN") return res.status(403).json({ error: "Só administradores gerenciam usuários." });
  next();
}
router.use(requireAdmin);

const pub = { id: true, name: true, email: true, role: true, createdAt: true } as const;

router.get("/", async (_req, res) => {
  const users = await prisma.user.findMany({ select: pub, orderBy: { createdAt: "asc" } });
  res.json({ users, roles: Object.keys(ROLE_LABEL).map((k) => ({ role: k, label: (ROLE_LABEL as any)[k], summary: (ROLE_SUMMARY as any)[k] })) });
});

router.post("/", async (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: "Nome, e-mail e senha são obrigatórios." });
  if (typeof password !== "string" || password.length < MIN_PASSWORD) return res.status(400).json({ error: `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.` });
  if (role !== undefined && !isRoleName(role)) return res.status(400).json({ error: "Perfil inválido." });
  const mail = String(email).trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(mail)) return res.status(400).json({ error: "E-mail inválido." });
  if (await prisma.user.findUnique({ where: { email: mail } })) return res.status(409).json({ error: "E-mail já cadastrado." });
  const user = await prisma.user.create({ data: { name: String(name).trim().slice(0, 120), email: mail, passwordHash: await bcrypt.hash(password, 10), role: (role as any) || "QA" }, select: pub });
  res.status(201).json(user);
});

async function adminCount() {
  return prisma.user.count({ where: { role: "ADMIN" as any } });
}

router.put("/:id", async (req: AuthRequest, res) => {
  const { name, role } = req.body || {};
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: "Usuário não encontrado." });
  if (role !== undefined && !isRoleName(role)) return res.status(400).json({ error: "Perfil inválido." });
  if (role !== undefined && target.role === "ADMIN" && role !== "ADMIN" && (await adminCount()) <= 1) return res.status(409).json({ error: "Precisa existir pelo menos um administrador." });
  const user = await prisma.user.update({ where: { id: target.id }, data: { ...(typeof name === "string" && name.trim() ? { name: name.trim().slice(0, 120) } : {}), ...(role ? { role: role as any } : {}) }, select: pub });
  res.json(user);
});

router.post("/:id/password", async (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== "string" || password.length < MIN_PASSWORD) return res.status(400).json({ error: `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.` });
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: "Usuário não encontrado." });
  await prisma.user.update({ where: { id: target.id }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  res.json({ ok: true });
});

router.delete("/:id", async (req: AuthRequest, res) => {
  if (req.params.id === req.userId) return res.status(409).json({ error: "Você não pode remover o seu próprio usuário." });
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: "Usuário não encontrado." });
  if (target.role === "ADMIN" && (await adminCount()) <= 1) return res.status(409).json({ error: "Precisa existir pelo menos um administrador." });
  try {
    await prisma.projectMember.deleteMany({ where: { userId: target.id } });
    await prisma.user.delete({ where: { id: target.id } });
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: "Este usuário tem histórico (casos, bugs ou registros) e não pode ser removido. Troque o perfil para Leitor e redefina a senha." });
  }
});

export default router;
