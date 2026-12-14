/**
 * Monta o relatório de bugs (Markdown para PDF/DOCX, ou CSV pra planilha)
 * a partir dos bugs reais do projeto — determinístico, sem IA, pra não
 * ter risco de invenção/alucinação num documento que lista dados que
 * precisam ser exatos.
 *
 * Inclui, quando disponível: passos do caso de teste que encontrou o bug,
 * ambiente/URL, evidências (prints embutidos de verdade, não só link),
 * causa provável e correção sugerida do Agente Investigador, e a issue
 * externa sincronizada (GitHub/Jira).
 */

import { pathOnly, sanitizeUrl } from "./screen-measure";

interface TestCaseStep {
  action: string;
  expected: string;
}

interface BugRow {
  title: string;
  severity: string;
  priority: string;
  status: string;
  description: string;
  stepsToReproduce?: string | null;
  environment?: string | null;
  probableCause?: string | null;
  suggestedFix?: string | null;
  externalIssueUrl?: string | null;
  evidenceUrls: string[];
  createdAt: Date;
  testCase?: { title: string; steps: unknown; module?: string | null } | null;
  executionId?: string | null;
  investigationData?: {
    videoUrl?: string;
    networkErrors?: { url: string; status: number; method?: string }[];
    measure?: {
      calls?: { method: string; path: string; status: number }[];
      decoded?: { where: string; label?: string; fields: Record<string, string> }[];
      changes?: { key: string; from: string; to: string; fromLabel?: string; toLabel?: string }[];
    } | null;
  } | null;
}

/**
 * Resumo de rede de um bug para o relatório: só o que já está guardado no bug (sem corpos de resposta, sem dados pessoais).
 * O registro completo fica no botão "Network" do QA Autopilot.
 */
export function networkSummary(b: Pick<BugRow, "investigationData" | "executionId">): { dataCalls: number; errors: string[]; changes: string[]; params: string[] } | null {
  const inv = b.investigationData;
  if (!inv) return null;
  const errors = (inv.networkErrors || [])
    .slice(0, 5)
    .map((n) => `${n.method ? n.method + " " : ""}${pathOnly(sanitizeUrl(n.url))} → HTTP ${n.status}`);
  const m = inv.measure;
  const changes = (m?.changes || [])
    .slice(0, 5)
    .map((c) => `${c.key}: ${c.from} → ${c.to}${c.fromLabel || c.toLabel ? ` (de “${c.fromLabel || "?"}” para “${c.toLabel || "?"}”)` : ""}`);
  const params = (m?.decoded || [])
    .slice(0, 6)
    .map((d) => `${d.label || d.where}: ${Object.entries(d.fields).slice(0, 5).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  const dataCalls = m?.calls?.length || 0;
  if (!errors.length && !changes.length && !params.length && !dataCalls) return null;
  return { dataCalls, errors, changes, params };
}

function formatTestCaseSteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return (steps as TestCaseStep[]).map(
    (s, i) => `${i + 1}. ${s.action} → resultado esperado: ${s.expected}`
  );
}

/**
 * @param serverBaseUrl usado pra transformar o caminho relativo do vídeo
 * (ex: /uploads/videos/xxx.webm) num link completo e clicável no
 * documento (ex: http://localhost:3333/uploads/videos/xxx.webm) — sem
 * isso, o link não funcionaria fora do navegador com o app aberto.
 */
export function buildBugReportMarkdown(
  projectName: string,
  bugs: BugRow[],
  serverBaseUrl?: string
): string {
  const lines: string[] = [];
  lines.push(`# Relatório de Bugs — ${projectName}`);
  lines.push("");
  lines.push(`Gerado em ${new Date().toLocaleString("pt-BR")} — ${bugs.length} bug(s) no total`);
  lines.push("");

  const bySeverity: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  for (const b of bugs) {
    bySeverity[b.severity] = (bySeverity[b.severity] || 0) + 1;
    byStatus[b.status] = (byStatus[b.status] || 0) + 1;
  }

  lines.push("## Resumo por severidade");
  for (const [sev, count] of Object.entries(bySeverity)) lines.push(`- ${sev}: ${count}`);
  lines.push("");

  lines.push("## Resumo por status");
  for (const [status, count] of Object.entries(byStatus)) lines.push(`- ${status}: ${count}`);
  lines.push("");

  lines.push("## Bugs");
  lines.push("");

  if (bugs.length === 0) {
    lines.push("Nenhum bug registrado neste projeto.");
  }

  for (const b of bugs) {
    const moduleTag = b.testCase?.module && !b.title.startsWith("[") ? `[${b.testCase.module}] ` : "";
    lines.push(`## ${moduleTag}[${b.severity}/${b.priority}/${b.status}] ${b.title}`);
    lines.push(b.description || "(sem descrição)");
    lines.push("");

    if (b.environment) {
      lines.push(`### Ambiente / URL onde foi encontrado`);
      lines.push(b.environment);
      lines.push("");
    }

    if (b.testCase) {
      lines.push(`### Passos do caso de teste que encontrou o bug`);
      lines.push(`Caso de teste: ${b.testCase.title}${b.testCase.module ? ` (módulo: ${b.testCase.module})` : ""}`);
      const steps = formatTestCaseSteps(b.testCase.steps);
      if (steps.length > 0) {
        lines.push(...steps);
      }
      lines.push("");
    }

    if (b.stepsToReproduce) {
      lines.push(`### Passos para reproduzir`);
      lines.push(b.stepsToReproduce);
      lines.push("");
    }

    const hasEvidence = (b.evidenceUrls && b.evidenceUrls.length > 0) || b.investigationData?.videoUrl;
    if (hasEvidence) {
      lines.push(`### Evidências`);
      if (b.evidenceUrls) {
        for (let i = 0; i < b.evidenceUrls.length; i++) {
          const u = String(b.evidenceUrls[i]);
          // imagem de verdade (.png/.jpg/.webp) é embutida; link do Drive, HAR etc. vira link comum para não aparecer quebrado
          const isImg = /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(u);
          lines.push(isImg ? `![Evidência ${i + 1} — ${b.title}](${u})` : `- [Evidência ${i + 1}${/\.har(\?.*)?$/i.test(u) ? " (HAR)" : ""} — ${b.title}](${u})`);
        }
      }
      if (b.investigationData?.videoUrl) {
        const videoLink = serverBaseUrl
          ? `${serverBaseUrl}${b.investigationData.videoUrl}`
          : b.investigationData.videoUrl;
        lines.push(`[▶ Vídeo da execução](${videoLink})`);
        lines.push(`O sistema precisa estar rodando localmente pra esse link abrir.`);
      }
      lines.push("");
    }

    const net = networkSummary(b);
    if (net) {
      lines.push(`### Rede (o que a tela recebeu)`);
      if (net.dataCalls) lines.push(`${net.dataCalls} chamada(s) de dados observadas durante a execução.`);
      if (net.errors.length) {
        lines.push(`Chamadas com erro:`);
        for (const e of net.errors) lines.push(`- ${e}`);
      }
      if (net.params.length) {
        lines.push(`Parâmetros decodificados (base64):`);
        for (const p of net.params) lines.push(`- ${p}`);
      }
      if (net.changes.length) {
        lines.push(`Valores que mudam entre os passos (podem indicar onde diverge):`);
        for (const c of net.changes) lines.push(`- ${c}`);
      }
      lines.push(`Registro completo (chamadas, respostas e console): botão "Network" do bug no QA Autopilot${b.executionId ? ` (execução ${String(b.executionId).slice(0, 8)})` : ""}.`);
      lines.push("");
    }

    if (b.probableCause) {
      lines.push(`### Causa provável (Agente Investigador)`);
      lines.push(b.probableCause);
      lines.push("");
    }
    if (b.suggestedFix) {
      lines.push(`### Correção sugerida`);
      lines.push(b.suggestedFix);
      lines.push("");
    }
    if (b.externalIssueUrl) {
      lines.push(`### Issue externa`);
      lines.push(b.externalIssueUrl);
      lines.push("");
    }
    lines.push(`Aberto em: ${b.createdAt.toLocaleDateString("pt-BR")}`);
    lines.push("");
  }

  return lines.join("\n");
}

function csvEscape(value: string): string {
  return `"${(value || "").replace(/"/g, '""')}"`;
}

export function buildBugReportCsv(bugs: BugRow[], serverBaseUrl?: string): string {
  const header = [
    "Título",
    "Módulo",
    "Severidade",
    "Prioridade",
    "Status",
    "Descrição",
    "Ambiente/URL",
    "Caso de teste",
    "Causa provável",
    "Correção sugerida",
    "Issue externa",
    "Vídeo da execução",
    "Chamadas com erro",
    "Mudanças entre passos",
    "Qtd. evidências",
    "Criado em",
  ];

  const rows = bugs.map((b) =>
    [
      b.title,
      b.testCase?.module || "",
      b.severity,
      b.priority,
      b.status,
      b.description,
      b.environment || "",
      b.testCase?.title || "",
      b.probableCause || "",
      b.suggestedFix || "",
      b.externalIssueUrl || "",
      b.investigationData?.videoUrl
        ? `${serverBaseUrl || ""}${b.investigationData.videoUrl}`
        : "",
      (networkSummary(b)?.errors || []).join("; "),
      (networkSummary(b)?.changes || []).join("; "),
      String((b.evidenceUrls?.length || 0) + (b.investigationData?.videoUrl ? 1 : 0)),
      b.createdAt.toLocaleDateString("pt-BR"),
    ]
      .map(csvEscape)
      .join(",")
  );

  // BOM no início pra abrir com acentuação correta no Excel
  return "\uFEFF" + [header.map(csvEscape).join(","), ...rows].join("\n");
}