import { Router } from "express";
import { authMiddleware } from "../middleware/auth";
import { prisma } from "../config/db";
import { API_FORMATS } from "../services/export";
import { buildApiZip, checkBaseUrl, importSpec, loadSpec, summarize } from "../services/api-project.service";
import { saveCredential } from "../services/test-data.service";

const router = Router();
router.use(authMiddleware);

// Formatos de exportação disponíveis
router.get("/formats", (_req, res) => res.json({ formats: API_FORMATS }));

// Contrato atual do projeto (resumo)
router.get("/", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const spec = await loadSpec(projectId);
  const token = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: "credential", name: "api" } } });
  res.json({ spec: spec ? summarize(spec) : null, hasToken: !!(token?.data as any)?.passwordEnc });
});

// Importa o contrato (URL ou texto JSON/YAML)
router.post("/", async (req, res) => {
  const { projectId, url, text, baseUrl } = req.body || {};
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  try {
    const { saved, warnings } = await importSpec(String(projectId), { url, text, baseUrl });
    res.status(201).json({ spec: summarize(saved), warnings });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível importar o contrato." });
  }
});

// Ajustes: URL base, cabeçalho/prefixo de autenticação, permitir escrita, token
router.put("/", async (req, res) => {
  const { projectId, baseUrl, authHeader, authPrefix, allowWrites, token } = req.body || {};
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const spec = await loadSpec(String(projectId));
  if (!spec) return res.status(404).json({ error: "Importe o contrato primeiro." });
  const data: Record<string, unknown> = {};
  if (typeof baseUrl === "string") {
    try {
      data.baseUrl = checkBaseUrl(baseUrl);
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
  }
  if (typeof authHeader === "string" && /^[A-Za-z0-9\-]+$/.test(authHeader)) data.authHeader = authHeader;
  if (typeof authPrefix === "string") data.authPrefix = authPrefix.slice(0, 30);
  if (typeof allowWrites === "boolean") data.allowWrites = allowWrites;
  if (typeof token === "string" && token.trim()) await saveCredential(String(projectId), { profile: "api", username: "", password: token.trim() }, "api");
  const saved = Object.keys(data).length ? await prisma.apiSpec.update({ where: { id: spec.id }, data }) : spec;
  res.json({ spec: summarize(saved) });
});

router.delete("/", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  await prisma.apiSpec.deleteMany({ where: { projectId } });
  res.status(204).end();
});

// Baixa os testes de API em Playwright, Postman, pytest ou REST Assured
router.post("/export", async (req, res) => {
  const { projectId, format, options } = req.body || {};
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  if (!API_FORMATS.some((f) => f.id === format)) return res.status(400).json({ error: "Formato inválido." });
  try {
    const { buffer, fileName, warnings, total } = await buildApiZip(String(projectId), format, options);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("X-Export-Total", String(total));
    res.setHeader("X-Export-Warnings", String(warnings.length));
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-Export-Total, X-Export-Warnings");
    res.send(buffer);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Não foi possível exportar." });
  }
});

export default router;
