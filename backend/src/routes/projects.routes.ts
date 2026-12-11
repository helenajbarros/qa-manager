import { Router } from "express";
import crypto from "crypto";
import { prisma } from "../config/db";
import { encryptSecret } from "../utils/secret";
import { authMiddleware } from "../middleware/auth";
import { normalizeBaseUrl } from "../utils/url";

const router = Router();
router.use(authMiddleware);

function maskProject(p: any) {
  const { authPassword, ...rest } = p;
  return { ...rest, hasAuthConfigured: !!(p.authUsername && p.authPassword) };
}

router.get("/", async (_req, res) => {
  const projects = await prisma.project.findMany({
    include: { _count: { select: { testCases: true, bugs: true, members: true } } },
    orderBy: { createdAt: "desc" },
  });
  res.json(projects.map(maskProject));
});

router.post("/", async (req, res) => {
  const { name, description, repositoryUrl, baseUrl, authLoginUrl, authUsername, authPassword } = req.body;
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) return res.status(400).json({ error: "Nome é obrigatório" });
  if (cleanName.length > 120) return res.status(400).json({ error: "O nome do projeto pode ter no máximo 120 caracteres" });

  let normalizedBase: string | null;
  let normalizedLogin: string | null;
  try {
    normalizedBase = normalizeBaseUrl(baseUrl);
    normalizedLogin = normalizeBaseUrl(authLoginUrl);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }

  const project = await prisma.project.create({
    data: {
      name: cleanName,
      description: description || undefined,
      repositoryUrl: repositoryUrl || undefined,
      baseUrl: normalizedBase ?? undefined,
      authLoginUrl: normalizedLogin ?? undefined,
      authUsername: authUsername || undefined,
      authPassword: authPassword ? encryptSecret(authPassword) : undefined,
    },
  });
  res.status(201).json(maskProject(project));
});

router.get("/:id", async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: { testCases: true, bugs: true, members: { include: { user: true } } },
  });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });
  res.json(maskProject(project));
});

router.put("/:id", async (req, res) => {
  const { name, description, repositoryUrl, baseUrl, authLoginUrl, authUsername, authPassword } = req.body;
  const data: any = {};

  if (name !== undefined) {
    const cleanName = String(name).trim();
    if (!cleanName) return res.status(400).json({ error: "Nome é obrigatório" });
    data.name = cleanName;
  }
  if (description !== undefined) data.description = description;
  if (repositoryUrl !== undefined) data.repositoryUrl = repositoryUrl || null;
  if (authUsername !== undefined) data.authUsername = authUsername || null;

  // Campo enviado em branco ("") limpa o valor salvo; campo ausente mantém.
  try {
    if (baseUrl !== undefined) data.baseUrl = normalizeBaseUrl(baseUrl);
    if (authLoginUrl !== undefined) data.authLoginUrl = normalizeBaseUrl(authLoginUrl);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }

  // só sobrescreve a senha se veio uma nova — em branco mantém a que já
  // estava salva (o frontend nunca recebe a senha de volta pra reenviar)
  if (authPassword) data.authPassword = encryptSecret(authPassword);

  const existing = await prisma.project.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ error: "Projeto não encontrado" });

  const project = await prisma.project.update({ where: { id: req.params.id }, data });
  res.json(maskProject(project));
});

router.delete("/:id", async (req, res) => {
  await prisma.project.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;
