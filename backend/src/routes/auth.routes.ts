import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { prisma } from "../config/db";

const router = Router();

// Barra tentativa de adivinhar senha: 10 tentativas de login por 15 minutos
// por IP (configurável). Em testes automatizados, defina AUTH_RATE_LIMIT alto.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT || 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Muitas tentativas. Tente novamente em 15 minutos." },
});

const MIN_PASSWORD_LENGTH = 8;

router.post("/login", authLimiter, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email e senha são obrigatórios" });
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return res.status(401).json({ error: "Credenciais inválidas" });

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return res.status(401).json({ error: "Credenciais inválidas" });

  const token = jwt.sign(
    { sub: user.id, role: user.role },
    process.env.JWT_SECRET as string,
    { expiresIn: "8h" }
  );

  res.json({
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
});

router.post("/register", authLimiter, async (req, res) => {
  const { name, email, password } = req.body;

  // Cadastro aberto = qualquer pessoa na internet vira usuária (e usuários
  // podem criar e executar scripts). Só é permitido se ALLOW_REGISTRATION=true
  // ou se ainda não existe nenhum usuário (primeiro acesso).
  const registrationOpen = process.env.ALLOW_REGISTRATION === "true" || (await prisma.user.count()) === 0;
  if (!registrationOpen) {
    return res.status(403).json({ error: "Cadastro desativado. Peça a um administrador para criar sua conta." });
  }

  if (!name || !email || !password) {
    return res.status(400).json({ error: "Nome, email e senha são obrigatórios" });
  }

  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres` });
  }

  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) return res.status(409).json({ error: "Email já cadastrado" });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { name, email, passwordHash },
  });

  res.status(201).json({ id: user.id, name: user.name, email: user.email });
});

export default router;
