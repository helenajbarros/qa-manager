import { Router } from "express";
import { prisma } from "../config/db";
import { authMiddleware } from "../middleware/auth";
import { saveCredential, saveFieldRule, slug } from "../services/test-data.service";
import { buildTestDataWorkbook, importTestData } from "../services/test-data-excel.service";
import { learnFromTestCases } from "../services/case-learning.service";

const router = Router();
router.use(authMiddleware);

// Tudo da massa de dados de um projeto (senhas nunca saem — só "tem senha: sim/não").
router.get("/", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const rows = await prisma.testData.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } });
  res.json({
    credentials: rows
      .filter((r: any) => r.kind === "credential")
      .map((r: any) => ({
        id: r.id,
        profile: r.name,
        username: r.data?.username || "",
        hasPassword: !!r.data?.passwordEnc,
        environment: r.data?.environment || "",
        source: r.source,
      })),
    fields: rows
      .filter((r: any) => r.kind === "field" && r.confirmed)
      .map((r: any) => ({ id: r.id, key: r.name, ...r.data, source: r.source })),
    suggestions: rows
      .filter((r: any) => r.kind === "field" && !r.confirmed)
      .map((r: any) => ({ id: r.id, key: r.name, ...r.data, confidence: r.confidence })),
    datasets: rows.filter((r: any) => r.kind === "dataset").map((r: any) => ({ id: r.id, name: r.name, ...r.data })),
  });
});

router.post("/credentials", async (req, res) => {
  const { projectId, profile, username, password, environment } = req.body;
  if (!projectId || !profile || !username) return res.status(400).json({ error: "Informe o perfil e o usuário." });
  const row = await saveCredential(projectId, { profile, username, password, environment });
  res.status(201).json({ id: row.id });
});

router.post("/fields", async (req, res) => {
  const { projectId, key, type, valid, invalid } = req.body;
  if (!projectId || !key || !slug(key)) return res.status(400).json({ error: "Informe o nome do campo." });
  const list = (v: unknown) =>
    Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
  const row = await saveFieldRule(projectId, { key, type, valid: list(valid), invalid: list(invalid) });
  res.status(201).json({ id: row.id });
});

// Aprova uma sugestão do agente: os exemplos vistos viram valores válidos.
router.post("/:id/confirm", async (req, res) => {
  const row = await prisma.testData.findUnique({ where: { id: req.params.id } });
  if (!row) return res.status(404).json({ error: "Não encontrado" });
  const d: any = row.data || {};
  const valid = d.valid?.length ? d.valid : (d.examples || []).slice(0, 3);
  await prisma.testData.update({
    where: { id: row.id },
    data: { confirmed: true, confidence: 100, data: { ...d, valid } },
  });
  res.json({ ok: true });
});

// "Aprender com meus casos": lê os testes aprovados e sugere valores de campos.
router.post("/learn", async (req, res) => {
  const { projectId } = req.body;
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  res.json(await learnFromTestCases(projectId));
});

router.delete("/:id", async (req, res) => {
  await prisma.testData.deleteMany({ where: { id: req.params.id } });
  res.status(204).send();
});

// Excel: modelo, exportação e importação (arquivo em base64, como o resto do sistema)
router.get("/excel/template", async (_req, res) => {
  const buf = await buildTestDataWorkbook("", true);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="massa-de-dados-modelo.xlsx"');
  res.send(buf);
});

router.get("/excel/export", async (req, res) => {
  const projectId = String(req.query.projectId || "");
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório" });
  const buf = await buildTestDataWorkbook(projectId);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="massa-de-dados.xlsx"');
  res.send(buf);
});

router.post("/excel/import", async (req, res) => {
  const { projectId, fileBase64 } = req.body;
  if (!projectId || !fileBase64) return res.status(400).json({ error: "projectId e fileBase64 são obrigatórios" });
  const result = await importTestData(projectId, Buffer.from(fileBase64, "base64"));
  res.json(result);
});

export default router;
