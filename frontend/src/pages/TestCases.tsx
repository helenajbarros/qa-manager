import React, { useEffect, useState, useRef, FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, liveWsUrl, apiErrorMessage } from "../api/client";
import ExportDialog from "../components/ExportDialog";
import RemoteScreen, { RecordingInfo } from "../components/RemoteScreen";
import AIModeBadge from "../components/AIModeBadge";

interface Project { id: string; name: string; baseUrl?: string; }
interface StepScreenshot { label: string; url: string; }
interface RawExecution {
  id: string;
  status: "PENDING" | "PASSED" | "FAILED" | "BLOCKED" | "SKIPPED";
  durationMs?: number | null;
  evidenceUrl?: string | null;
  loginScreenshotUrl?: string | null;
  stepScreenshots?: StepScreenshot[] | null;
  videoUrl?: string | null;
  visualDiffUrl?: string | null;
  visualDiffPercent?: number | null;
  notes?: string | null;
  executedAt: string;
}
interface TestCase {
  id: string;
  title: string;
  module?: string | null;
  startPath?: string | null;
  type: string;
  priority: string;
  status: string;
  steps: { action: string; expected: string }[];
  isAutomated: boolean;
  automationScript?: string | null;
  baselineScreenshotUrl?: string | null;
  executions?: RawExecution[];
  tags?: string[];
  bugs?: { id: string; title: string; status: string; severity?: string }[];
}
interface VisualDiff {
  diffPercent: number;
  diffUrl?: string;
  dimensionsChanged?: boolean;
}
interface RunResult {
  status: "PASSED" | "FAILED";
  durationMs: number;
  evidenceUrl?: string;
  loginScreenshotUrl?: string;
  stepScreenshots?: StepScreenshot[];
  videoUrl?: string;
  errorMessage?: string;
  visualDiff?: VisualDiff | null;
}

const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3333";

interface RecordedPart {
  name: string;
  steps: { action: string; expected: string }[];
  automationScript: string;
  warnings: string[];
}
interface RecordResult {
  actions: unknown[];
  finalTitle?: string;
  finalUrl?: string;
  parts: RecordedPart[];
}
const VISUAL_THRESHOLD = 1; // % — mesmo valor do backend, só para exibir a cor certa

export default function TestCases() {
  const [searchParams] = useSearchParams();
  const highlightCase = searchParams.get("case");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  // vindo de um bug ou do relatório: rola até o caso e destaca
  useEffect(() => { if (highlightCase) setTimeout(() => document.getElementById(`case-${highlightCase}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 500); }, [highlightCase, testCases.length]);
  const [requirementText, setRequirementText] = useState("");
  const [moduleInput, setModuleInput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [createTab, setCreateTab] = useState<"ai" | "record" | "import" | "excel" | "devtools">("ai");
  const [showDevtoolsImport, setShowDevtoolsImport] = useState(false);
  const [devtoolsJson, setDevtoolsJson] = useState("");
  const [devtoolsTitle, setDevtoolsTitle] = useState("");
  const [devtoolsModule, setDevtoolsModule] = useState("");
  const [devtoolsImporting, setDevtoolsImporting] = useState(false);
  const [devtoolsResult, setDevtoolsResult] = useState<string | null>(null);
  const [recordingSessionId, setRecordingSessionId] = useState<string | null>(null);
  const [recordingStatus, setRecordingStatus] = useState<"idle" | "recording" | "done" | "error">("idle");
  const [recordedSteps, setRecordedSteps] = useState<{ action: string; expected: string }[] | null>(null);
  const [recordedScript, setRecordedScript] = useState<string | null>(null);
  const [recordWarnings, setRecordWarnings] = useState<string[]>([]);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordModule, setRecordModule] = useState("");
  const [recordTitle, setRecordTitle] = useState("");
  const [recordSkipLogin, setRecordSkipLogin] = useState(false);
  const [recordUsedSkipLogin, setRecordUsedSkipLogin] = useState(false);
  const [savingRecording, setSavingRecording] = useState(false);
  const [recordInfo, setRecordInfo] = useState<RecordingInfo | null>(null);
  const [recordResult, setRecordResult] = useState<RecordResult | null>(null);
  const [partName, setPartName] = useState("");
  const [recordPacing, setRecordPacing] = useState(false);
  const [saveWhole, setSaveWhole] = useState(true);
  const [saveParts, setSaveParts] = useState(true);
  const [liveExecutionId, setLiveExecutionId] = useState<string | null>(null);
  const [liveFrame, setLiveFrame] = useState<string | null>(null);
  const liveWsRef = useRef<WebSocket | null>(null);
  const [importText, setImportText] = useState("");
  const [importModule, setImportModule] = useState("");
  const [importGenerateE2E, setImportGenerateE2E] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [excelModule, setExcelModule] = useState("");
  const [excelGenerateE2E, setExcelGenerateE2E] = useState(true);
  const [excelImporting, setExcelImporting] = useState(false);
  const [excelResult, setExcelResult] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Agora rastreamos "ocupado" por caso de teste (Set), não mais um único
  // id — assim vários casos podem rodar em paralelo na execução em lote.
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Record<string, RunResult>>({});
  const [runErrors, setRunErrors] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [liveSlowMo, setLiveSlowMo] = useState(250); // ms entre ações no "ver ao vivo"
  const [composing, setComposing] = useState(false);
  const [batchTotal, setBatchTotal] = useState(0);
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null);
  const [scriptDraft, setScriptDraft] = useState("");
  const [savingScript, setSavingScript] = useState(false);

  function markRunning(id: string, running: boolean) {
    setRunningIds((prev) => {
      const next = new Set(prev);
      if (running) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  useEffect(() => {
    api.get("/projects").then((res) => {
      setProjects(res.data);
      if (res.data[0]) setProjectId(res.data[0].id);
    });
  }, []);

  useEffect(() => {
    if (!projectId) return;
    api.get(`/test-cases?projectId=${projectId}`).then((res) => {
      const list: TestCase[] = res.data;
      setTestCases(list);

      // Restaura o último resultado de cada caso a partir do banco — sem
      // isso, o resultado "sumia" toda vez que você saía e voltava pra
      // essa tela (ele só existia na memória do navegador).
      const restored: Record<string, RunResult> = {};
      for (const tc of list) {
        const last = tc.executions?.[0];
        if (last && last.status !== "PENDING") {
          restored[tc.id] = {
            status: last.status as "PASSED" | "FAILED",
            durationMs: last.durationMs || 0,
            evidenceUrl: last.evidenceUrl || undefined,
            loginScreenshotUrl: last.loginScreenshotUrl || undefined,
            stepScreenshots: last.stepScreenshots || undefined,
            videoUrl: last.videoUrl || undefined,
            errorMessage: last.notes || undefined,
            visualDiff:
              last.visualDiffPercent != null
                ? { diffPercent: last.visualDiffPercent, diffUrl: last.visualDiffUrl || undefined }
                : null,
          };
        }
      }
      setResults(restored);
    });
    setSelectedIds(new Set());
  }, [projectId]);

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    setError("");
    setGenerating(true);
    try {
      const { data } = await api.post("/ai/generate-test-cases", {
        requirementText,
        projectId,
        module: moduleInput.trim() || undefined,
        save: true,
      });
      setTestCases((prev) => [...data.testCases, ...prev]);
      setRequirementText("");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Erro ao gerar casos de teste");
    } finally {
      setGenerating(false);
    }
  }

  async function handleStartRecording() {
    if (!projectId) return;
    setRecordError(null);
    setRecordedScript(null);
    setRecordedSteps(null);
    setRecordResult(null);
    setRecordWarnings([]);
    setRecordInfo(null);
    setPartName("");
    setRecordingStatus("recording");
    try {
      const { data } = await api.post("/test-cases/record", { projectId, skipLogin: recordSkipLogin });
      setRecordingSessionId(data.sessionId);
      setRecordUsedSkipLogin(!!data.usedSkipLogin);
      if (data.loginWarning) {
        setRecordError(
          `⚠ Login automático não confirmado (${data.loginWarning}) — a gravação já começou mesmo assim, confira se caiu na tela certa.`
        );
      }
    } catch (err: any) {
      setRecordError(apiErrorMessage(err, "Erro ao iniciar gravação"));
      setRecordingStatus("error");
    }
  }

  async function handleTogglePause() {
    if (!recordingSessionId) return;
    try {
      const { data } = await api.post(`/test-cases/record/${recordingSessionId}/pause`, { paused: !recordInfo?.paused });
      setRecordInfo(data);
    } catch (err: any) {
      setRecordError(apiErrorMessage(err, "Não consegui pausar/retomar"));
    }
  }

  async function handleNewPart() {
    if (!recordingSessionId) return;
    try {
      const { data } = await api.post(`/test-cases/record/${recordingSessionId}/part`, { name: partName });
      setRecordInfo(data);
      setPartName("");
    } catch (err: any) {
      setRecordError(apiErrorMessage(err, "Não consegui marcar a parte"));
    }
  }

  function applyRecordResult(data: any) {
    setRecordedSteps(data.steps);
    setRecordedScript(data.automationScript);
    setRecordWarnings(Array.isArray(data.warnings) ? data.warnings : []);
    setRecordResult({
      actions: data.actions || [],
      finalTitle: data.finalTitle,
      finalUrl: data.finalUrl,
      parts: Array.isArray(data.parts) ? data.parts : [],
    });
  }

  async function handleStopRecording() {
    if (!recordingSessionId) return;
    try {
      const { data } = await api.post(`/test-cases/record/${recordingSessionId}/stop`, { projectId, pacing: recordPacing });
      applyRecordResult(data);
      setSaveParts((data.parts?.length || 0) > 1);
      setSaveWhole(true);
      setRecordingStatus("done");
    } catch (err: any) {
      setRecordError(apiErrorMessage(err, "Erro ao encerrar gravação"));
      setRecordingStatus("error");
    }
  }

  // Liga/desliga "manter o ritmo": refaz o script a partir das ações gravadas
  async function handleRebuild(pacing: boolean) {
    setRecordPacing(pacing);
    if (!recordResult) return;
    try {
      const { data } = await api.post("/test-cases/record/build", {
        projectId,
        actions: recordResult.actions,
        finalTitle: recordResult.finalTitle,
        finalUrl: recordResult.finalUrl,
        pacing,
      });
      applyRecordResult(data);
    } catch (err: any) {
      setRecordError(apiErrorMessage(err, "Erro ao refazer o script"));
    }
  }

  async function handleCancelRecording() {
    if (recordingSessionId && recordingStatus === "recording") {
      await api.post(`/test-cases/record/${recordingSessionId}/cancel`).catch(() => {});
    }
    setRecordingSessionId(null);
    setRecordingStatus("idle");
    setRecordedScript(null);
    setRecordedSteps(null);
    setRecordResult(null);
    setRecordInfo(null);
    setRecordError(null);
  }

  async function handleSaveRecording() {
    if (!recordedScript || !recordedSteps || !recordTitle.trim()) return;
    const parts = recordResult?.parts || [];
    const multi = parts.length > 1;
    if (!saveWhole && !(multi && saveParts)) {
      setRecordError("Marque pelo menos uma opção para salvar.");
      return;
    }
    setSavingRecording(true);
    try {
      let created: any[];
      if (!multi) {
        const { data } = await api.post("/test-cases/record/save", {
          projectId,
          module: recordModule.trim() || undefined,
          title: recordTitle.trim(),
          steps: recordedSteps,
          automationScript: recordedScript,
          usedSkipLogin: recordUsedSkipLogin,
        });
        created = [data];
      } else {
        const items: any[] = [];
        if (saveWhole) items.push({ name: "__whole__", steps: recordedSteps, automationScript: recordedScript });
        if (saveParts) parts.forEach((pt) => items.push({ name: pt.name, steps: pt.steps, automationScript: pt.automationScript }));
        const { data } = await api.post("/test-cases/record/save-parts", {
          projectId,
          module: recordModule.trim() || undefined,
          title: recordTitle.trim(),
          usedSkipLogin: recordUsedSkipLogin,
          items,
        });
        created = data;
      }
      setTestCases((prev) => [...created.slice().reverse(), ...prev]);
      setRecordingStatus("idle");
      setRecordedScript(null);
      setRecordedSteps(null);
      setRecordResult(null);
      setRecordingSessionId(null);
      setRecordTitle("");
      setRecordModule("");
      setRecordError(null);
    } catch (err: any) {
      setRecordError(apiErrorMessage(err, "Erro ao salvar caso de teste gravado"));
    } finally {
      setSavingRecording(false);
    }
  }

  async function handleImportDevtoolsRecording(e: FormEvent) {
    e.preventDefault();
    setDevtoolsResult(null);
    setDevtoolsImporting(true);
    try {
      const { data } = await api.post("/test-cases/import-devtools-recording", {
        projectId,
        module: devtoolsModule.trim() || undefined,
        title: devtoolsTitle.trim(),
        recordingJson: devtoolsJson,
      });
      setTestCases((prev) => [data, ...prev]);
      setDevtoolsResult("✅ Caso de teste criado com sucesso!");
      setDevtoolsJson("");
      setDevtoolsTitle("");
      setDevtoolsModule("");
    } catch (err: any) {
      setDevtoolsResult(`❌ ${err?.response?.data?.error || "Erro ao importar gravação"}`);
    } finally {
      setDevtoolsImporting(false);
    }
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault();
    setImportResult(null);
    setImporting(true);
    try {
      const { data } = await api.post("/test-cases/import", {
        projectId,
        module: importModule.trim() || undefined,
        documentText: importText,
        generateE2E: importGenerateE2E,
      });
      setTestCases((prev) => [...data.testCases, ...prev]);
      setImportResult(`✅ ${data.imported} caso(s) de teste importado(s) com sucesso.`);
      setImportText("");
    } catch (err: any) {
      setImportResult(`❌ ${err?.response?.data?.error || "Erro ao importar documento"}`);
    } finally {
      setImporting(false);
    }
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        // reader.result vem como "data:...;base64,AAAA" — pega só a parte depois da vírgula
        const result = reader.result as string;
        resolve(result.split(",")[1] || "");
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleImportExcel(e: FormEvent) {
    e.preventDefault();
    if (!excelFile) return;
    setExcelResult(null);
    setExcelImporting(true);
    try {
      const fileBase64 = await fileToBase64(excelFile);
      const { data } = await api.post("/test-cases/import-excel", {
        projectId,
        module: excelModule.trim() || undefined,
        fileBase64,
        generateE2E: excelGenerateE2E,
      });
      setTestCases((prev) => [...data.testCases, ...prev]);
      const warningsText = data.warnings?.length ? ` (${data.warnings.length} aviso(s), veja detalhes)` : "";
      setExcelResult(`✅ ${data.imported} caso(s) de teste importado(s) da planilha.${warningsText}`);
      setExcelFile(null);
    } catch (err: any) {
      const warnings = err?.response?.data?.warnings;
      const warningsText = warnings?.length ? ` — ${warnings.join(" ")}` : "";
      setExcelResult(`❌ ${err?.response?.data?.error || "Erro ao importar planilha"}${warningsText}`);
    } finally {
      setExcelImporting(false);
    }
  }

  async function handleGenerateAutomation(id: string) {
    markRunning(id, true);
    setRunErrors((prev) => ({ ...prev, [id]: "" }));
    try {
      const { data } = await api.post(`/test-cases/${id}/generate-automation`);
      setTestCases((prev) => prev.map((tc) => (tc.id === id ? data : tc)));
    } catch (err: any) {
      setRunErrors((prev) => ({ ...prev, [id]: err?.response?.data?.error || "Erro ao gerar automação" }));
    } finally {
      markRunning(id, false);
    }
  }

  async function handleExecute(id: string, live?: boolean) {
    markRunning(id, true);
    setRunErrors((prev) => ({ ...prev, [id]: "" }));
    try {
      const { data } = await api.post(`/test-cases/${id}/execute`, live ? { live: true, slowMo: liveSlowMo } : { live: false });
      if (live) {
        setLiveExecutionId(id);
        setLiveFrame(null);
        connectLiveStream(data.execution.id);
      }
      pollExecution(data.execution.id, id, live ? data.execution.id : undefined);
    } catch (err: any) {
      setRunErrors((prev) => ({ ...prev, [id]: err?.response?.data?.error || "Erro ao executar" }));
      markRunning(id, false);
    }
  }

  function connectLiveStream(executionId: string) {
    liveWsRef.current?.close();
    const ws = new WebSocket(liveWsUrl(executionId));
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "frame") {
          setLiveFrame(`data:image/jpeg;base64,${msg.data}`);
        }
      } catch {
        // frame malformado — ignora e espera o próximo
      }
    };
    liveWsRef.current = ws;
  }

  function closeLiveStream() {
    liveWsRef.current?.close();
    liveWsRef.current = null;
    setLiveExecutionId(null);
    setLiveFrame(null);
  }

  // A execução roda em background (fila Redis/BullMQ), então aqui só
  // ficamos perguntando o status até sair de PENDING. Cada caso de teste
  // faz seu próprio polling independente — por isso vários rodam juntos
  // sem travar uns nos outros.
  function pollExecution(executionId: string, testCaseId: string, liveId?: string) {
    let consecutiveErrors = 0;
    const MAX_CONSECUTIVE_ERRORS = 5; // ~7.5s de rede soluçando antes de desistir de vez

    const interval = setInterval(async () => {
      try {
        const { data } = await api.get(`/executions/${executionId}`);
        consecutiveErrors = 0;
        if (data.status !== "PENDING") {
          clearInterval(interval);
          setResults((prev) => ({
            ...prev,
            [testCaseId]: {
              status: data.status,
              durationMs: data.durationMs,
              evidenceUrl: data.evidenceUrl,
              loginScreenshotUrl: data.loginScreenshotUrl,
              stepScreenshots: data.stepScreenshots,
              videoUrl: data.videoUrl,
              errorMessage: data.notes,
              visualDiff:
                data.visualDiffPercent != null
                  ? { diffPercent: data.visualDiffPercent, diffUrl: data.visualDiffUrl }
                  : null,
            },
          }));
          markRunning(testCaseId, false);
          if (liveId) closeLiveStream();
        }
      } catch {
        consecutiveErrors++;
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          clearInterval(interval);
          setRunErrors((prev) => ({
            ...prev,
            [testCaseId]: "Erro ao consultar o status da execução (várias tentativas falharam)",
          }));
          markRunning(testCaseId, false);
          if (liveId) closeLiveStream();
        }
        // erro isolado — tenta de novo no próximo tick, sem desistir na primeira falha
      }
    }, 1500);
  }

  async function handleSetBaseline(id: string) {
    markRunning(id, true);
    setRunErrors((prev) => ({ ...prev, [id]: "" }));
    try {
      const { data } = await api.post(`/test-cases/${id}/set-baseline`);
      setTestCases((prev) => prev.map((tc) => (tc.id === id ? data : tc)));
    } catch (err: any) {
      setRunErrors((prev) => ({ ...prev, [id]: err?.response?.data?.error || "Erro ao definir baseline" }));
    } finally {
      markRunning(id, false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Excluir este caso de teste? Essa ação não pode ser desfeita.")) return;
    try {
      await api.delete(`/test-cases/${id}`);
      setTestCases((prev) => prev.filter((tc) => tc.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao excluir o caso de teste. Tenta de novo.");
    }
  }

  function openScriptEditor(tc: TestCase) {
    setEditingScriptId(tc.id);
    setScriptDraft(tc.automationScript || "");
  }

  async function handleSaveScript(id: string) {
    setSavingScript(true);
    try {
      const { data } = await api.put(`/test-cases/${id}`, {
        automationScript: scriptDraft,
        isAutomated: true,
      });
      setTestCases((prev) => prev.map((tc) => (tc.id === id ? { ...tc, ...data } : tc)));
      setEditingScriptId(null);
    } catch (err: any) {
      setRunErrors((prev) => ({ ...prev, [id]: err?.response?.data?.error || "Erro ao salvar script" }));
    } finally {
      setSavingScript(false);
    }
  }

  async function handleSetModule(id: string) {
    const current = testCases.find((tc) => tc.id === id)?.module || "";
    const value = window.prompt("Nome do módulo (ex: Login, Cadastro, Checkout):", current);
    if (value === null) return; // cancelou
    try {
      const { data } = await api.put(`/test-cases/${id}`, { module: value.trim() || null });
      setTestCases((prev) => prev.map((tc) => (tc.id === id ? { ...tc, module: data.module } : tc)));
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao salvar o módulo. Tenta de novo.");
    }
  }

  async function handleSetStartPath(id: string) {
    const current = testCases.find((tc) => tc.id === id)?.startPath || "";
    const value = window.prompt(
      "Caminho direto dessa tela (ex: /cadastro). O script já começa navegando pra lá:",
      current
    );
    if (value === null) return; // cancelou
    const trimmed = value.trim();
    const normalized = trimmed && !trimmed.startsWith("/") ? `/${trimmed}` : trimmed;
    try {
      const { data } = await api.put(`/test-cases/${id}`, { startPath: normalized || null });
      setTestCases((prev) => prev.map((tc) => (tc.id === id ? { ...tc, startPath: data.startPath } : tc)));
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao salvar o link direto. Tenta de novo.");
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllAutomated() {
    setSelectedIds(new Set(testCases.filter((tc) => tc.isAutomated).map((tc) => tc.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleToggleRegression(id: string) {
    const tc = testCases.find((t) => t.id === id);
    if (!tc) return;
    const current = tc.tags || [];
    const newTags = current.includes("regressivo")
      ? current.filter((t) => t !== "regressivo")
      : [...current, "regressivo"];
    try {
      const { data } = await api.put(`/test-cases/${id}`, { tags: newTags });
      setTestCases((prev) => prev.map((t) => (t.id === id ? { ...t, tags: data.tags } : t)));
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao salvar. Tenta de novo.");
    }
  }

  // Liga/desliga se ESSE caso deve usar o login automático do projeto na
  // hora de executar, mesmo sendo um caso gravado. Útil quando a gravação
  // capturou os passos de login mas você prefere deixar o projeto cuidar
  // disso (ex: pra não precisar regravar se a senha mudar).
  async function handleToggleAutoLogin(id: string) {
    const tc = testCases.find((t) => t.id === id);
    if (!tc) return;
    const current = tc.tags || [];
    const newTags = current.includes("auto-login")
      ? current.filter((t) => t !== "auto-login")
      : [...current, "auto-login"];
    try {
      const { data } = await api.put(`/test-cases/${id}`, { tags: newTags });
      setTestCases((prev) => prev.map((t) => (t.id === id ? { ...t, tags: data.tags } : t)));
    } catch (err: any) {
      alert(err?.response?.data?.error || "Erro ao salvar. Tenta de novo.");
    }
  }

  // Roda todos os casos selecionados de uma vez, em paralelo — cada um
  // enfileira seu próprio job e faz seu próprio polling. Aceita uma lista
  // direta de ids (usado pelo botão "Executar regressivos do módulo"),
  // ou usa a seleção manual por checkbox se não vier nada.
  async function handleBatchExecute(idsOverride?: string[]) {
    const source = idsOverride || Array.from(selectedIds);
    const ids = source.filter((id) => testCases.find((tc) => tc.id === id)?.isAutomated);
    if (ids.length === 0) return;
    setSelectedIds(new Set(ids));
    setBatchTotal(ids.length);
    await Promise.all(ids.map((id) => handleExecute(id)));
  }

  // Junta os selecionados (na ordem de seleção) num único teste de ponta a ponta
  const [exportIds, setExportIds] = useState<string[] | null>(null);
  function handleExportSelected() {
    const ids = Array.from(selectedIds).filter((id) => testCases.find((tc) => tc.id === id)?.isAutomated);
    setExportIds(ids);
  }

  async function handleCompose() {
    const ids = Array.from(selectedIds).filter((id) => testCases.find((tc) => tc.id === id)?.isAutomated);
    if (ids.length < 2) {
      window.alert("Selecione pelo menos 2 testes automatizados. Eles rodam na ordem em que você os selecionou.");
      return;
    }
    const title = window.prompt("Nome do teste de ponta a ponta:", "Fluxo completo");
    if (!title || !title.trim()) return;
    setComposing(true);
    try {
      const { data } = await api.post("/test-cases/compose", { ids, title: title.trim() });
      setTestCases((prev) => [data, ...prev]);
      setSelectedIds(new Set());
    } catch (err: any) {
      window.alert(apiErrorMessage(err, "Não consegui juntar os testes"));
    } finally {
      setComposing(false);
    }
  }

  const selectedCount = selectedIds.size;
  const batchInProgress = batchTotal > 0 && Array.from(selectedIds).some((id) => runningIds.has(id));
  const batchDoneCount = Array.from(selectedIds).filter((id) => results[id] && !runningIds.has(id)).length;
  const batchPassed = Array.from(selectedIds).filter((id) => results[id]?.status === "PASSED").length;
  const batchFailed = Array.from(selectedIds).filter((id) => results[id]?.status === "FAILED").length;

  return (
    <div>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-100 flex items-center gap-3">
            Casos de Teste <AIModeBadge />
          </h1>
          <p className="text-sm text-slate-500 mt-1">Crie, organize e execute a automação dos seus testes.</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button
            onClick={() => setShowCreatePanel((s) => !s)}
            className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium px-4 py-2 rounded-lg whitespace-nowrap"
          >
            {showCreatePanel ? "Fechar" : "+ Novo caso de teste"}
          </button>
        </div>
      </div>

      {showCreatePanel && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl mb-6 overflow-hidden">
          <div className="flex overflow-x-auto border-b border-slate-800">
            {([
              { key: "ai", label: "🤖 Gerar com IA" },
              { key: "record", label: "🔴 Gravar ao vivo" },
              { key: "import", label: "📄 Importar documento" },
              { key: "excel", label: "📊 Importar planilha Excel" },
              { key: "devtools", label: "📥 Importar do DevTools" },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                onClick={() => setCreateTab(tab.key)}
                className={`px-4 py-3 text-sm whitespace-nowrap border-b-2 transition-colors ${
                  createTab === tab.key
                    ? "border-indigo-500 text-slate-100"
                    : "border-transparent text-slate-500 hover:text-slate-300"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-5">
          {createTab === "ai" && (
      <form onSubmit={handleGenerate}>
        <div className="text-xs text-slate-500 mb-3">
          Descreva o requisito/funcionalidade e a IA gera casos de teste (happy path, negativos e edge cases) automaticamente.
        </div>
        <input
          className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
          placeholder="Módulo (opcional) — ex: Login, Cadastro, Checkout. Ajuda a organizar os bugs depois."
          value={moduleInput}
          onChange={(e) => setModuleInput(e.target.value)}
        />
        <textarea
          className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
          placeholder="Ex: Tela de cadastro com nome, email e senha. Email deve ser único e senha deve ter no mínimo 8 caracteres."
          rows={3}
          value={requirementText}
          onChange={(e) => setRequirementText(e.target.value)}
          required
        />
        {error && <div className="text-sm text-red-400 mb-3">{error}</div>}
        <button
          disabled={generating || !projectId}
          className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          {generating ? "Gerando..." : "Gerar Casos de Teste"}
        </button>
      </form>
          )}

          {createTab === "devtools" && (
      <div>
        <div className="text-xs text-slate-500 mb-1">
          Outra forma de gravar, usando a ferramenta nativa do Chrome — você testa no seu navegador normal, sem
          nenhuma transmissão remota envolvida.
        </div>
        {true && (
          <>
            <ol className="text-xs text-slate-500 list-decimal list-inside space-y-1 mt-3 mb-4">
              <li>No site que você quer testar, aperta <strong className="text-slate-300">F12</strong></li>
              <li>
                Vai na aba <strong className="text-slate-300">Recorder</strong> (se não aparecer, clica em ⋮ →
                More tools → Recorder)
              </li>
              <li>Clica em "Create a new recording" → dá um nome → "Start recording"</li>
              <li>Faz o teste manualmente (login, clicar, preencher, salvar...)</li>
              <li>Clica em "End recording"</li>
              <li>Clica no ícone de exportar → <strong className="text-slate-300">"Export as JSON"</strong></li>
              <li>Abre o arquivo baixado, copia todo o conteúdo, e cola aqui embaixo</li>
            </ol>
            <form onSubmit={handleImportDevtoolsRecording}>
              <input
                className="w-full mb-2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
                placeholder="Título do caso de teste"
                value={devtoolsTitle}
                onChange={(e) => setDevtoolsTitle(e.target.value)}
                required
              />
              <input
                className="w-full mb-2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
                placeholder="Módulo (opcional)"
                value={devtoolsModule}
                onChange={(e) => setDevtoolsModule(e.target.value)}
              />
              <textarea
                className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono outline-none focus:border-emerald-500"
                placeholder="Cole aqui o JSON exportado do DevTools Recorder..."
                rows={8}
                value={devtoolsJson}
                onChange={(e) => setDevtoolsJson(e.target.value)}
                required
              />
              {devtoolsResult && <div className="text-sm mb-3">{devtoolsResult}</div>}
              <button
                disabled={devtoolsImporting || !projectId}
                className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                {devtoolsImporting ? "Importando..." : "Importar gravação"}
              </button>
            </form>
          </>
        )}
      </div>
          )}

          {createTab === "record" && (
      <div>
        <div className="text-xs text-slate-500 mb-3">
          Sem precisar de nada instalado — você controla o navegador direto pela tela abaixo
          (clica e digita nela normalmente). O sistema grava tudo e já monta o caso de teste com
          os passos e o script certinhos, baseados no que você realmente fez.
        </div>

        {recordingStatus === "idle" && (
          <>
            <label className="flex items-start gap-2 mb-3 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={recordSkipLogin}
                onChange={(e) => setRecordSkipLogin(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Já estou logado — pular a gravação do login (usa o "Login automático" configurado
                em Projetos → Editar). O login roda na mesma sessão que continua a gravação, então
                funciona mesmo em sites que guardam a sessão de formas diferentes.
              </span>
            </label>
            <button
              onClick={handleStartRecording}
              disabled={!projectId}
              className="bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              🔴 Iniciar gravação
            </button>
          </>
        )}

        {recordingStatus === "recording" && (
          <div>
            <div className="text-sm text-red-400 mb-2 flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${recordInfo?.paused ? "bg-amber-400" : "bg-red-500 animate-pulse"}`} />
              {recordInfo?.paused
                ? "Gravação PAUSADA — o que você fizer agora não vira passo"
                : "Gravando — clique e digite direto na tela abaixo (Ctrl+C / Ctrl+V funcionam com o seu computador)"}
            </div>
            {recordError && <div className="text-xs text-amber-400 mb-2">{recordError}</div>}
            {recordingSessionId ? (
              <RemoteScreen
                wsUrl={liveWsUrl(recordingSessionId)}
                onStatus={(info) => setRecordInfo(info)}
                className="mb-3"
              />
            ) : (
              <div className="text-xs text-slate-500 mb-3">Iniciando…</div>
            )}
            <div className="flex flex-wrap gap-2 items-center mb-3">
              <button
                onClick={handleTogglePause}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-2 rounded-lg"
              >
                {recordInfo?.paused ? "▶ Retomar gravação" : "⏸ Pausar"}
              </button>
              <input
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleNewPart()}
                placeholder="Nome da próxima parte (ex.: Criar bug)"
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none focus:border-indigo-500 w-64"
              />
              <button
                onClick={handleNewPart}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-2 rounded-lg"
              >
                ✂ Nova parte
              </button>
              <label className="text-xs text-slate-400 flex items-center gap-1.5 ml-auto">
                <input type="checkbox" checked={recordPacing} onChange={(e) => setRecordPacing(e.target.checked)} />
                Manter o ritmo (esperas) no script
              </label>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => recordingSessionId && window.open(`/recorder/${recordingSessionId}`, "qa_recorder", "width=1600,height=960")}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-2 rounded-lg"
              >
                🗗 Abrir em janela separada
              </button>
              <button
                onClick={handleStopRecording}
                className="bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                ⏹ Parar gravação
              </button>
              <button onClick={handleCancelRecording} className="text-xs text-slate-500 hover:text-red-400 px-3 py-2">
                Cancelar
              </button>
            </div>
          </div>
        )}

        {recordingStatus === "error" && (
          <div>
            <div className="text-sm text-red-400 mb-3">{recordError}</div>
            <button
              onClick={handleCancelRecording}
              className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg"
            >
              Fechar
            </button>
          </div>
        )}

        {recordingStatus === "done" && recordedScript && recordedSteps && (
          <div>
            <div className="text-sm text-emerald-400 mb-3">
              ✅ Gravação concluída! {recordedSteps.length} passo(s) capturado(s). Dá um nome pro
              caso de teste e salva.
            </div>
            <input
              className="w-full mb-2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              placeholder="Título do caso de teste"
              value={recordTitle}
              onChange={(e) => setRecordTitle(e.target.value)}
            />
            <input
              className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              placeholder="Módulo (opcional)"
              value={recordModule}
              onChange={(e) => setRecordModule(e.target.value)}
            />
            {recordWarnings.length > 0 && (
              <div className="mb-3 text-xs text-amber-300 bg-amber-950/40 border border-amber-800/60 rounded-lg p-3">
                <div className="font-medium mb-1">⚠ Revise antes de salvar:</div>
                <ul className="list-disc list-inside space-y-0.5">
                  {recordWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {(recordResult?.parts.length || 0) > 1 && (
              <div className="mb-3 text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-1.5">
                <div className="text-slate-400">
                  Você gravou {recordResult!.parts.length} partes: {recordResult!.parts.map((x) => x.name).join(" → ")}
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={saveWhole} onChange={(e) => setSaveWhole(e.target.checked)} />
                  Salvar o teste de ponta a ponta (tudo em sequência)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={saveParts} onChange={(e) => setSaveParts(e.target.checked)} />
                  Salvar cada parte como um teste separado
                </label>
              </div>
            )}
            <label className="mb-3 text-xs text-slate-400 flex items-center gap-1.5">
              <input type="checkbox" checked={recordPacing} onChange={(e) => handleRebuild(e.target.checked)} />
              Manter o ritmo da gravação (refaz o script — descarta edições manuais)
            </label>
            {recordError && <div className="text-xs text-amber-400 mb-2">{recordError}</div>}
            <details className="mb-3">
              <summary className="text-xs text-slate-500 cursor-pointer">Ver passos capturados</summary>
              <ol className="text-xs text-slate-400 list-decimal list-inside bg-slate-950 border border-slate-800 rounded-lg p-3 mt-2 space-y-1">
                {recordedSteps.map((s, i) => (
                  <li key={i}>{s.action}</li>
                ))}
              </ol>
            </details>
            <details className="mb-3">
              <summary className="text-xs text-slate-500 cursor-pointer">Ver / editar o script gerado</summary>
              <textarea
                className="w-full mt-2 h-56 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-300 outline-none focus:border-indigo-500"
                spellCheck={false}
                value={recordedScript}
                onChange={(e) => setRecordedScript(e.target.value)}
              />
              <div className="text-[11px] text-slate-500 mt-1">
                Pode ajustar seletores ou remover passos. Scripts com process, require, eval etc. são bloqueados por segurança.
              </div>
            </details>
            <div className="flex gap-2">
              <button
                onClick={handleSaveRecording}
                disabled={savingRecording || !recordTitle.trim()}
                className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                {savingRecording ? "Salvando..." : "Salvar caso de teste"}
              </button>
              <button
                onClick={handleCancelRecording}
                className="text-xs text-slate-500 hover:text-slate-300 px-3 py-2"
              >
                Descartar
              </button>
            </div>
          </div>
        )}
      </div>
          )}

          {createTab === "import" && (
      <div>
        {true && (
          <>
            <div className="text-xs text-slate-500 mt-2 mb-3">
              Cole aqui um documento com vários casos já escritos no formato: <code className="text-slate-400">## Título do caso</code>,
              depois <code className="text-slate-400">**Pré-condição:**</code>, <code className="text-slate-400">**Passos:**</code> (numerados)
              e <code className="text-slate-400">**Resultado esperado:**</code>. Cada bloco <code className="text-slate-400">##</code> vira
              um caso de teste real — sem IA, é leitura direta do texto.
            </div>
            <form onSubmit={handleImport}>
              <input
                className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                placeholder="Módulo pra todos os casos importados (opcional) — ex: Bugs"
                value={importModule}
                onChange={(e) => setImportModule(e.target.value)}
              />
              <label className="flex items-start gap-2 mb-3 text-xs text-slate-400">
                <input
                  type="checkbox"
                  checked={importGenerateE2E}
                  onChange={(e) => setImportGenerateE2E(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Gerar também um caso <strong className="text-purple-300">[E2E]</strong> combinando os
                  passos de todos os casos importados em sequência — pra testar o módulo inteiro de
                  uma vez, sem reiniciar do login a cada cenário. Revise os passos antes de rodar
                  (alguns cenários podem ser contraditórios entre si, ex: preencher tudo vs deixar em branco).
                </span>
              </label>
              <textarea
                className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono outline-none focus:border-indigo-500"
                placeholder="Cole o documento inteiro aqui..."
                rows={10}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                required
              />
              {importResult && <div className="text-sm mb-3">{importResult}</div>}
              <button
                disabled={importing || !projectId}
                className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                {importing ? "Importando..." : "Importar casos de teste"}
              </button>
            </form>
          </>
        )}
      </div>
          )}

          {createTab === "excel" && (
      <div>
        <div className="text-xs text-slate-500 mt-2 mb-3">
          Já mantém seus casos de teste numa planilha? Importa tudo de uma vez — cada linha é um
          passo; deixe "Título do Caso" em branco nas linhas seguintes de um mesmo caso pra
          agrupar os passos automaticamente. Depois de importado, use "Gerar automação" em cada
          caso pra transformar os passos em script de verdade, pronto pra rodar sozinho.
        </div>
        <a
          href="/modelo-casos-de-teste.xlsx"
          download
          className="inline-flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 mb-4 bg-indigo-500/10 border border-indigo-500/20 rounded-lg px-3 py-2"
        >
          ⬇️ Baixar planilha modelo (com exemplo e instruções)
        </a>
        <form onSubmit={handleImportExcel}>
          <input
            className="w-full mb-3 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            placeholder="Módulo padrão pra casos sem módulo definido na planilha (opcional)"
            value={excelModule}
            onChange={(e) => setExcelModule(e.target.value)}
          />
          <label className="flex items-start gap-2 mb-3 text-xs text-slate-400">
            <input
              type="checkbox"
              checked={excelGenerateE2E}
              onChange={(e) => setExcelGenerateE2E(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Gerar também um caso <strong className="text-purple-300">[E2E]</strong> combinando os
              passos de todos os casos importados em sequência.
            </span>
          </label>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => setExcelFile(e.target.files?.[0] || null)}
            className="w-full mb-3 text-sm text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-500 file:text-white file:text-sm hover:file:bg-indigo-400"
            required
          />
          {excelResult && <div className="text-sm mb-3">{excelResult}</div>}
          <button
            disabled={excelImporting || !projectId || !excelFile}
            className="bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            {excelImporting ? "Importando..." : "Importar planilha"}
          </button>
        </form>
      </div>
          )}
          </div>
        </div>
      )}

      {testCases.length > 0 && (
        <div className="flex items-center gap-3 flex-wrap mb-4 bg-slate-900 border border-slate-800 rounded-2xl p-3">
          <button
            onClick={selectAllAutomated}
            className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg"
          >
            Selecionar todos automatizados ({testCases.filter((tc) => tc.isAutomated).length})
          </button>
          {selectedCount > 0 && (
            <button onClick={clearSelection} className="text-xs text-slate-500 hover:text-slate-300 px-2 py-1.5">
              Limpar seleção
            </button>
          )}
          <button
            onClick={handleExportSelected}
            title="Baixa os testes como um projeto pronto (Playwright, Cypress, Python ou Java) — os selecionados, ou todos os automatizados se nada estiver selecionado"
            className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg ml-auto"
          >
            ⬇ Exportar projeto{selectedCount > 0 ? ` (${selectedCount})` : ""}
          </button>
          <button
            onClick={handleCompose}
            disabled={selectedCount < 2 || composing}
            title="Junta os testes selecionados, na ordem da seleção, num único teste de ponta a ponta"
            className="text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-3 py-1.5 rounded-lg"
          >
            🔗 Juntar em ponta a ponta
          </button>
          <label className="text-xs text-slate-400 flex items-center gap-1.5">
            Velocidade ao vivo
            <select
              value={liveSlowMo}
              onChange={(e) => setLiveSlowMo(Number(e.target.value))}
              className="bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-xs text-slate-200"
            >
              <option value={0}>Rápida</option>
              <option value={250}>Normal</option>
              <option value={600}>Lenta</option>
              <option value={1200}>Bem lenta</option>
            </select>
          </label>
          <button
            onClick={() => handleBatchExecute()}
            disabled={selectedCount === 0 || batchInProgress}
            className="text-xs bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-medium px-4 py-1.5 rounded-lg"
          >
            {batchInProgress ? "Executando em lote..." : `▶ Executar selecionados (${selectedCount})`}
          </button>
          {batchTotal > 0 && (
            <div className="text-xs text-slate-400 w-full">
              {batchInProgress
                ? `Rodando... ${batchDoneCount}/${batchTotal} concluído(s)`
                : `Lote concluído: ${batchDoneCount}/${batchTotal} · ✅ ${batchPassed} passou(aram) · ❌ ${batchFailed} falhou(aram)`}
            </div>
          )}
        </div>
      )}

      {(() => {
        const NO_MODULE = "__sem_modulo__";
        const groups: { key: string; label: string; items: TestCase[] }[] = [];
        for (const tc of testCases) {
          const key = tc.module || NO_MODULE;
          const label = tc.module || "Sem módulo";
          let group = groups.find((g) => g.key === key);
          if (!group) {
            group = { key, label, items: [] };
            groups.push(group);
          }
          group.items.push(tc);
        }

        if (testCases.length === 0) {
          return <div className="text-sm text-slate-600">Nenhum caso de teste ainda. Rode o Autopilot, grave um fluxo ou crie um caso em “Novo caso de teste”.</div>;
        }

        return (
          <div className="space-y-8">
            {groups.map((group) => {
              const hasE2E = group.items.some((tc) => /\[e2e\]/i.test(tc.title));
              const regressionIds = group.items
                .filter((tc) => tc.tags?.includes("regressivo") && tc.isAutomated)
                .map((tc) => tc.id);
              return (
                <div key={group.key}>
                  <div className="flex items-center gap-2 mb-3">
                    <div className="text-sm font-medium text-slate-300">🏷️ {group.label}</div>
                    <span className="text-xs text-slate-600">({group.items.length})</span>
                    {!hasE2E && (
                      <span
                        className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-full px-2 py-0.5"
                        title='Nenhum caso com "[E2E]" no título neste módulo ainda'
                      >
                        ⚠ sem fluxo E2E
                      </span>
                    )}
                    {regressionIds.length > 0 && (
                      <button
                        onClick={() => handleBatchExecute(regressionIds)}
                        disabled={batchInProgress}
                        className="text-xs bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 text-amber-300 px-2 py-0.5 rounded-full ml-auto"
                        title="Roda só os casos marcados como regressivos deste módulo, sem rodar o módulo inteiro"
                      >
                        🔁 Executar regressivos ({regressionIds.length})
                      </button>
                    )}
                  </div>
                  <div className="space-y-3">
                    {group.items.map((tc) => {
          const result = results[tc.id];
          const runError = runErrors[tc.id];
          const isBusy = runningIds.has(tc.id);
          const isSelected = selectedIds.has(tc.id);
          return (
            <div
              key={tc.id}
              id={`case-${tc.id}`}
              className={`bg-slate-900 border rounded-2xl p-5 transition-colors ${
                isSelected || highlightCase === tc.id ? "border-indigo-500" : "border-slate-800"
              }`}
            >
              <div className="flex justify-between items-start mb-2 gap-3">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(tc.id)}
                    disabled={!tc.isAutomated}
                    title={!tc.isAutomated ? "Gere a automação antes de incluir no lote" : "Selecionar pro lote"}
                    className="mt-1.5"
                  />
                  <div>
                    <div className={`font-medium whitespace-pre-line ${/\[e2e\]/i.test(tc.title) ? "text-purple-300" : "text-slate-100"}`}>
                      {tc.title}
                    </div>
                    {!!tc.bugs?.length && (
                      <div className="mt-1.5 text-xs flex flex-wrap gap-2 items-center">
                        <span className="text-red-300">🐞 {tc.bugs.length} bug{tc.bugs.length > 1 ? "s" : ""} ligado{tc.bugs.length > 1 ? "s" : ""}:</span>
                        {tc.bugs.slice(0, 4).map((b) => (
                          <Link key={b.id} to={`/bugs?bug=${b.id}`} className="px-2 py-0.5 rounded-full bg-red-500/10 text-red-200 hover:bg-red-500/20 max-w-[320px] truncate" title={b.title}>
                            {b.title.slice(0, 60)} · {b.status === "OPEN" ? "aberto" : b.status === "IN_PROGRESS" ? "em andamento" : b.status === "IN_REVIEW" ? "em revisão" : b.status === "RESOLVED" ? "resolvido" : b.status === "REOPENED" ? "reaberto" : "fechado"}
                          </Link>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-1.5 mt-1.5 flex-wrap">
                      <button
                        onClick={() => handleSetModule(tc.id)}
                        className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                          tc.module
                            ? "border-slate-700 bg-slate-800 text-slate-300 hover:border-indigo-500"
                            : "border-dashed border-slate-700 text-slate-600 hover:text-indigo-400 hover:border-indigo-500"
                        }`}
                        title="Definir/editar módulo (organiza os bugs por módulo)"
                      >
                        {tc.module ? `🏷️ ${tc.module}` : "🏷️ definir módulo"}
                      </button>
                      <button
                        onClick={() => handleSetStartPath(tc.id)}
                        className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                          tc.startPath
                            ? "border-slate-700 bg-slate-800 text-slate-300 hover:border-indigo-500"
                            : "border-dashed border-slate-700 text-slate-600 hover:text-indigo-400 hover:border-indigo-500"
                        }`}
                        title="Caminho direto dessa tela — o script já começa navegando pra lá"
                      >
                        {tc.startPath ? `🔗 ${tc.startPath}` : "🔗 definir link direto"}
                      </button>
                      <button
                        onClick={() => handleToggleRegression(tc.id)}
                        className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                          tc.tags?.includes("regressivo")
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                            : "border-dashed border-slate-700 text-slate-600 hover:text-amber-400 hover:border-amber-500"
                        }`}
                        title="Marcar como teste regressivo — permite rodar só os regressivos de um módulo, sem rodar tudo"
                      >
                        {tc.tags?.includes("regressivo") ? "🔁 regressivo" : "🔁 marcar como regressivo"}
                      </button>
                      {tc.tags?.includes("gravado") && (
                        <button
                          onClick={() => handleToggleAutoLogin(tc.id)}
                          className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                            tc.tags?.includes("auto-login")
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                              : "border-dashed border-slate-700 text-slate-600 hover:text-emerald-400 hover:border-emerald-500"
                          }`}
                          title="Ao executar, usar o Login automático do projeto em vez do login que foi gravado neste caso"
                        >
                          {tc.tags?.includes("auto-login") ? "🔑 usando login automático" : "🔑 usar login automático"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 text-xs items-start shrink-0">
                  <span className="px-2 py-1 rounded-full bg-slate-800 text-slate-400">{tc.type}</span>
                  <span className="px-2 py-1 rounded-full bg-slate-800 text-slate-400">{tc.priority}</span>
                  <span className="px-2 py-1 rounded-full bg-indigo-500/15 text-indigo-300">{tc.status}</span>
                  {tc.isAutomated && (
                    <span className="px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-400">automatizado</span>
                  )}
                  <button
                    onClick={() => handleDelete(tc.id)}
                    title="Excluir caso de teste"
                    className="px-2 py-1 rounded-full bg-slate-800 hover:bg-red-500/20 text-slate-500 hover:text-red-400"
                  >
                    🗑
                  </button>
                </div>
              </div>
              <details className="mb-3">
                <summary className="text-xs text-slate-500 hover:text-slate-400 cursor-pointer select-none">
                  📋 {tc.steps?.length || 0} passo(s) — ver detalhes
                </summary>
                <ol className="text-xs text-slate-500 list-decimal list-inside space-y-1 mt-2">
                  {tc.steps?.map((s, i) => (
                    <li key={i} className="whitespace-pre-line"><span className="text-slate-400">{s.action}</span> → {s.expected}</li>
                  ))}
                </ol>
              </details>

              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <button
                  onClick={() => handleGenerateAutomation(tc.id)}
                  disabled={isBusy}
                  className="text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 px-3 py-1.5 rounded-lg"
                >
                  {isBusy ? "..." : tc.isAutomated ? "🤖 Regerar automação" : "🤖 Gerar automação (IA)"}
                </button>
                <button
                  onClick={() => handleExecute(tc.id)}
                  disabled={isBusy || !tc.isAutomated}
                  title={!tc.isAutomated ? "Gere a automação primeiro" : ""}
                  className="text-xs bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-40 text-indigo-300 px-3 py-1.5 rounded-lg"
                >
                  {isBusy ? "Executando..." : "▶ Executar"}
                </button>
                <button
                  onClick={() => handleExecute(tc.id, true)}
                  disabled={isBusy || !tc.isAutomated}
                  title={!tc.isAutomated ? "Gere a automação primeiro" : "Assiste a execução em tempo real, sem precisar de nenhuma configuração extra"}
                  className="text-xs bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 text-red-300 px-3 py-1.5 rounded-lg"
                >
                  {isBusy && liveExecutionId === tc.id ? "🔴 Ao vivo..." : "🔴 Ver ao vivo"}
                </button>
                <button
                  onClick={() => handleSetBaseline(tc.id)}
                  disabled={isBusy}
                  title="Salva o último screenshot como referência para o Agente Visual"
                  className="text-xs bg-purple-500/15 hover:bg-purple-500/25 disabled:opacity-40 text-purple-300 px-3 py-1.5 rounded-lg"
                >
                  📸 {tc.baselineScreenshotUrl ? "Atualizar baseline visual" : "Definir baseline visual"}
                </button>
                {tc.isAutomated && (
                  <button
                    onClick={() => (editingScriptId === tc.id ? setEditingScriptId(null) : openScriptEditor(tc))}
                    className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg"
                  >
                    {editingScriptId === tc.id ? "Fechar editor" : "✏️ Ver/editar script"}
                  </button>
                )}
                {tc.baselineScreenshotUrl && (
                  <img
                    src={`${API_URL}${tc.baselineScreenshotUrl}?t=${tc.id}`}
                    alt="Baseline visual"
                    title="Baseline visual atual"
                    className="h-8 w-8 object-cover rounded border border-slate-700"
                  />
                )}
              </div>

              {liveExecutionId === tc.id && (
                <div className="mb-3">
                  <div className="text-xs text-red-400 mb-1 flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> Ao vivo —
                    transmitido direto do navegador, sem precisar de nenhuma configuração de tela.
                  </div>
                  <div className="w-full aspect-video bg-black rounded-lg border border-red-500/30 flex items-center justify-center overflow-hidden">
                    {liveFrame ? (
                      <img src={liveFrame} alt="Execução ao vivo" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-xs text-slate-600">Conectando...</span>
                    )}
                  </div>
                </div>
              )}

              {editingScriptId === tc.id && (
                <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg p-3">
                  <div className="text-xs text-slate-500 mb-3">
                    Do lado esquerdo, os passos em português (o que você escreveu). Do lado
                    direito, o código Playwright que faz aquilo de verdade. Você já tem no escopo:{" "}
                    <code className="text-slate-400">page</code>,{" "}
                    <code className="text-slate-400">expect(valor).toContain(x)</code> /{" "}
                    <code className="text-slate-400">.toBe(x)</code>, e{" "}
                    <code className="text-slate-400">BASE_URL</code>.
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-xs text-slate-500 mb-1 font-medium">📝 Passos (texto)</div>
                      <div className="bg-slate-900 border border-slate-700 rounded-lg p-3 h-[300px] overflow-y-auto">
                        <ol className="text-xs text-slate-400 list-decimal list-inside space-y-3">
                          {tc.steps?.map((s, i) => (
                            <li key={i} className="whitespace-pre-line">
                              <span className="text-slate-300">{s.action}</span>
                              <div className="text-slate-600 pl-4">→ {s.expected}</div>
                            </li>
                          ))}
                        </ol>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs text-slate-500 mb-1 font-medium">💻 Código (editável)</div>
                      <textarea
                        className="w-full h-[300px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono outline-none focus:border-indigo-500 resize-none"
                        value={scriptDraft}
                        onChange={(e) => setScriptDraft(e.target.value)}
                        spellCheck={false}
                      />
                    </div>
                  </div>

                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => handleSaveScript(tc.id)}
                      disabled={savingScript}
                      className="text-xs bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-medium px-3 py-1.5 rounded-lg"
                    >
                      {savingScript ? "Salvando..." : "Salvar script"}
                    </button>
                    <button
                      onClick={() => setEditingScriptId(null)}
                      className="text-xs text-slate-500 hover:text-slate-300 px-3 py-1.5"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {runError && <div className="text-xs text-red-400 mb-2">{runError}</div>}

              {result && (
                <div className={`text-xs rounded-lg p-3 border ${
                  result.status === "PASSED"
                    ? "border-emerald-500/20 bg-emerald-500/5 text-emerald-300"
                    : "border-red-500/20 bg-red-500/5 text-red-300"
                }`}>
                  <div className="font-medium mb-1">
                    {result.status === "PASSED" ? "✅ Passou" : "❌ Falhou"} · {result.durationMs}ms
                  </div>
                  {result.errorMessage && <div className="mb-2 text-red-400">{result.errorMessage}</div>}

                  {result.visualDiff && (
                    <div className={`mb-2 ${
                      result.visualDiff.diffPercent > VISUAL_THRESHOLD ? "text-amber-400" : "text-slate-400"
                    }`}>
                      👁️ Agente Visual: {result.visualDiff.diffPercent}% de diferença em relação ao baseline
                      {result.visualDiff.dimensionsChanged && " (o layout mudou de tamanho)"}
                    </div>
                  )}

                  {result.loginScreenshotUrl && (
                    <div className="mb-3">
                      <div className="text-slate-500 mb-1">
                        🔐 Tela logo após a tentativa de login automático (se ainda mostrar a tela de
                        login, é sinal de que o login não funcionou)
                      </div>
                      <a href={`${API_URL}${result.loginScreenshotUrl}`} target="_blank" rel="noreferrer">
                        <img
                          src={`${API_URL}${result.loginScreenshotUrl}`}
                          alt="Tela após tentativa de login"
                          className="rounded-lg border border-amber-500/40 max-h-56"
                        />
                      </a>
                    </div>
                  )}

                  {!!result.stepScreenshots?.length && (
                    <div className="mb-3">
                      <div className="text-slate-500 mb-1">
                        🎬 Passo a passo ({result.stepScreenshots.length} tela(s)) — veja exatamente
                        o que aconteceu em cada etapa
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {result.stepScreenshots.map((s, i) => (
                          <a
                            key={i}
                            href={`${API_URL}${s.url}`}
                            target="_blank"
                            rel="noreferrer"
                            title={s.label}
                            className="shrink-0"
                          >
                            <img
                              src={`${API_URL}${s.url}`}
                              alt={s.label}
                              className="h-24 rounded-lg border border-slate-700 hover:border-indigo-500 transition-colors"
                            />
                            <div className="text-[10px] text-slate-500 mt-1 w-24 truncate">{s.label}</div>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {result.videoUrl && (
                    <div className="mb-2">
                      <div className="text-slate-500 mb-1">🎥 Vídeo da execução (completo, do início ao fim)</div>
                      <video
                        src={`${API_URL}${result.videoUrl}`}
                        controls
                        className="rounded-lg border border-slate-800 max-h-64 max-w-full"
                      />
                    </div>
                  )}

                  <div className="flex gap-2">
                    {result.evidenceUrl && (
                      <div>
                        <div className="text-slate-500 mb-1">Screenshot</div>
                        <img
                          src={`${API_URL}${result.evidenceUrl}`}
                          alt="Evidência da execução"
                          className="rounded-lg border border-slate-800 max-h-56"
                        />
                      </div>
                    )}
                    {result.visualDiff?.diffUrl && (
                      <div>
                        <div className="text-slate-500 mb-1">Diferenças destacadas</div>
                        <img
                          src={`${API_URL}${result.visualDiff.diffUrl}`}
                          alt="Diferenças visuais destacadas"
                          className="rounded-lg border border-amber-500/30 max-h-56"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}
      {exportIds && projectId && <ExportDialog projectId={projectId} ids={exportIds} onClose={() => setExportIds(null)} />}
    </div>
  );
}
