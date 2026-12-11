/**
 * "Pistas para investigar": a partir de TUDO que foi capturado na falha (erro, console, rede, classificação),
 * monta indícios concretos + onde olhar primeiro + confiança. Determinístico (não inventa nada): só reorganiza
 * evidências reais. Entra na descrição do bug, junto da análise da IA quando houver.
 */
import { classifyFailure, Classification } from "./failure-classifier";

export interface LeadsInput {
  errorMessage?: string | null;
  consoleLogs?: string[];
  networkErrors?: { url: string; status: number; method?: string }[];
  visualDiffPercent?: number;
  classification?: Classification;
}

export interface Leads {
  evidence: string[];
  whereToLook: string[];
  confidence: "alta" | "média" | "baixa";
}

const pathOf = (url: string): string => {
  try {
    const u = new URL(url);
    return u.pathname + (u.search ? "?…" : "");
  } catch {
    return url.split("?")[0];
  }
};
const clip = (s: string, n = 160) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const firstLine = (s: string) => s.split("\n").map((l) => l.trim()).find(Boolean) || "";

export function buildLeads(input: LeadsInput): Leads {
  const msg = String(input.errorMessage || "");
  const logs = input.consoleLogs || [];
  const net = input.networkErrors || [];
  const cls = input.classification || classifyFailure(msg, net);
  const evidence: string[] = [];
  const where: string[] = [];
  let confidence: Leads["confidence"] = "baixa";

  const server = net.filter((n) => n.status >= 500);
  const auth = net.filter((n) => n.status === 401 || n.status === 403);
  const notFound = net.filter((n) => n.status === 404);
  const invalid = net.filter((n) => n.status === 400 || n.status === 422);
  const jsErr = logs.filter((l) => /typeerror|referenceerror|cannot read propert|undefined is not|uncaught|pageerror/i.test(l));

  if (server.length) {
    const s = server[0];
    evidence.push(`${s.method ? s.method + " " : ""}${pathOf(s.url)} respondeu HTTP ${s.status}${server.length > 1 ? ` (+${server.length - 1} chamada(s) com erro 5xx)` : ""}`);
    where.push(`Log do backend para ${pathOf(s.url)} no horário da execução (procure a exceção que gerou o ${s.status})`);
    where.push("Se acontece só com certos dados, compare o payload enviado com o que a rota espera");
    confidence = "alta";
  }
  if (auth.length) {
    const s = auth[0];
    evidence.push(`${pathOf(s.url)} respondeu HTTP ${s.status}`);
    where.push("Sessão/token usado no teste (expirou? perfil errado?) e a regra de permissão dessa rota");
    if (confidence === "baixa") confidence = "média";
  }
  if (notFound.length) {
    evidence.push(`${pathOf(notFound[0].url)} respondeu HTTP 404`);
    where.push("Se a rota/URL mudou, ou se o item consultado foi apagado/não existe nesse ambiente");
    if (confidence === "baixa") confidence = "média";
  }
  if (invalid.length) {
    evidence.push(`${pathOf(invalid[0].url)} respondeu HTTP ${invalid[0].status} (dados recusados)`);
    where.push("Validação da rota: o formulário enviou algo que a API não aceita? Compare campos obrigatórios e formatos");
    if (confidence === "baixa") confidence = "média";
  }
  if (jsErr.length) {
    evidence.push(`Erro de JavaScript no navegador: ${clip(firstLine(jsErr[0]))}`);
    where.push("Console do navegador na tela do teste: o stack trace aponta o componente que quebrou");
    confidence = server.length ? "alta" : "média";
  }

  const exp = msg.match(/Expected(?: string| substring| pattern)?:\s*(.+)/i);
  const rec = msg.match(/Received(?: string)?:\s*(.+)/i);
  if (exp || rec) {
    evidence.push(`Verificação não bateu${exp ? ` — esperado: ${clip(exp[1].trim(), 80)}` : ""}${rec ? ` — veio: ${clip(rec[1].trim(), 80)}` : ""}`);
    where.push("Regra de negócio ou texto da tela: confirme com o requisito se o esperado ainda vale (pode ser mudança intencional)");
    if (confidence === "baixa") confidence = "média";
  }
  const loc = msg.match(/(?:locator|getBy\w+)\(([^)]{1,120})\)/);
  if (/waiting for|strict mode|not visible|not attached|no element|Unable to find|Timeout \d+ms exceeded/i.test(msg) && !server.length && !jsErr.length) {
    evidence.push(`Elemento não encontrado${loc ? `: ${clip(loc[1])}` : ""}`);
    where.push("Print da execução: o elemento está na tela? Se mudou de texto/posição, o teste está desatualizado");
    where.push("Se o elemento depende de dado ou permissão, veja se o passo anterior realmente concluiu");
  }
  if (/net::ERR_|ECONNREFUSED|ENOTFOUND|Tempo limite do navegador/i.test(msg)) {
    evidence.push(`Falha de conexão/tempo: ${clip(firstLine(msg))}`);
    where.push("Se o ambiente estava no ar e acessível durante a execução (rede, VPN, certificado)");
  }
  if (input.visualDiffPercent) {
    evidence.push(`Tela ${input.visualDiffPercent}% diferente do baseline salvo`);
    where.push("CSS/layout alterado na tela comparada; se foi intencional, atualize o baseline visual");
    if (confidence === "baixa") confidence = "média";
  }
  if (!evidence.length && msg.trim()) evidence.push(`Erro registrado: ${clip(firstLine(msg))}`);
  if (!where.length) where.push("Assista ao vídeo/print da execução e reproduza os passos manualmente para confirmar o comportamento");

  where.push(`Classificação do robô: ${cls.category} — ${cls.reason}`);
  return { evidence, whereToLook: [...new Set(where)], confidence };
}

/** Texto final da "Causa provável" do bug: causa + indícios + onde olhar + confiança. */
export function formatProbableCause(
  investigation: { probableCause: string; affectedArea?: string } | null | undefined,
  leads: Leads
): string {
  const out: string[] = [];
  if (investigation?.probableCause) out.push(investigation.probableCause);
  if (investigation?.affectedArea) out.push(`Área provável: ${investigation.affectedArea}`);
  if (leads.evidence.length) out.push(`\nIndícios:\n${leads.evidence.map((e) => `- ${e}`).join("\n")}`);
  out.push(`\nOnde investigar primeiro:\n${leads.whereToLook.map((w, i) => `${i + 1}. ${w}`).join("\n")}`);
  out.push(`\nConfiança: ${leads.confidence}${leads.confidence === "baixa" ? " — são hipóteses, confirme reproduzindo manualmente" : ""}`);
  return out.join("\n").trim();
}
