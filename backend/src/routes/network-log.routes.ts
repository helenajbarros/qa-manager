import { Router } from "express";
import { authMiddleware } from "../middleware/auth";
import { loadNetworkLog } from "../services/network-log";

/** Rede e console de uma execução (aba "Network" do DevTools, sem abrir o DevTools). Só com login. */
const router = Router();
router.use(authMiddleware);

router.get("/:executionId", (req, res) => {
  const log = loadNetworkLog(String(req.params.executionId));
  if (!log) return res.status(404).json({ error: "Sem registro de rede para esta execução (só é guardado quando o teste falha, e por alguns dias)." });
  res.setHeader("Cache-Control", "no-store");
  res.json(log);
});

export default router;
