/**
 * Redação dos bugs abertos pelo robô, no padrão de um QA sênior — determinístico, sem IA:
 * título "[Módulo] o que falhou — sintoma", passo a passo numerado, "Como deveria ser" × "Como está",
 * ambiente, impacto, evidências e causa provável. Só reorganiza o que foi realmente capturado.
 */
import { measureSection, Measure } from "./screen-measure";
import { describeFailures, NetFailure } from "./network-evidence";
import { accessLines, BugAccess, UsedField } from "./bug-context";
import { scriptActions } from "./script-steps";

export interface BugStep {
  action?: string;
  expected?: string;
}
export interface BugInput {
  /** módulo/tela (vira o [colchete] do título) */
  module?: string | null;
  testTitle: string;
  steps?: BugStep[];
  baseUrl?: string | null;
  /** página onde aconteceu (exploratório) */
  pageUrl?: string | null;
  errorMessage?: string | null;
  consoleLogs?: string[];
  networkErrors?: { url: string; status: number; method?: string }[];
  /** detalhe das chamadas que falharam (cabeçalhos, tempo, trecho do corpo) e link do mini-HAR */
  netDetails?: NetFailure[];
  harUrl?: string;
  /** perfil/login usados e valores digitados (massa de dados) */
  access?: BugAccess;
  testData?: UsedField[];
  showSecrets?: boolean;
  /** último passo concluído antes da falha (ex.: "Passo 4: Clicar em Cadastrar") */
  failedStep?: string;
  visualDiffPercent?: number;
  severity: string;
  priority: string;
  category?: string;
  attempts?: number;
  probableCause?: string | null;
  suggestedFix?: string | null;
  evidence?: { screenshot?: string | null; video?: string | null; diff?: string | null };
  /** o teste/falha é de celular ou tablet */
  mobile?: boolean;
  /** tipo do teste em colchetes no título: MOBILE, PERFORMANCE, ACESSIBILIDADE, API, SEGURANÇA */
  label?: string | null;
  /** rodada do Autopilot, se houver */
  runLabel?: string;
  /** script que o robô executou: dele sai o passo a passo detalhado (cliques, campos) */
  script?: string | null;
  /** motivos de dúvida: o bug sai marcado "A CONFIRMAR" até o QA reproduzir */
  doubts?: string[];
  /** pré-condições escritas no caso de teste */
  preconditions?: string | null;
  /** o que a tela recebeu (parâmetros decodificados); só entra no bug quando há algo a mostrar */
  measure?: Measure | null;
  /** caminho inicial do caso (ex.: /usuarios), usado no link quando a falha não informou a tela */
  startPath?: string | null;
}

const SEV: Record<string, string> = { BLOCKER: "Bloqueante", CRITICAL: "Crítica", MAJOR: "Alta", MINOR: "Baixa" };
const PRI: Record<string, string> = { CRITICAL: "Urgente", HIGH: "Alta", MEDIUM: "Média", LOW: "Baixa" };
const SEV_MEANING: Record<string, string> = {
  BLOCKER: "impede o uso do sistema ou de uma função essencial",
  CRITICAL: "quebra uma função importante, sem alternativa para o usuário",
  MAJOR: "a função não se comporta como esperado e afeta o uso",
  MINOR: "problema localizado, com alternativa ou baixo efeito para o usuário",
};

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const clean = (s: string) =>
  String(s || "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .replace(/\r/g, "")
    .trim();
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url.split("?")[0];
  }
};

export const moduleLabel = (m?: string | null): string => {
  const raw = String(m || "").trim() || "Geral";
  const t = raw.charAt(0).toUpperCase() + raw.slice(1);
  return t.replace(/[\[\]]/g, "");
};

/** Linhas úteis do erro: sem stack trace, sem "Call log", sem ruído do Playwright. */
function meaningfulLines(msg: string): string[] {
  return clean(msg)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^at\s/.test(l) && !/^Call log:?$/i.test(l) && !/^-\s*(waiting|locator|navigat|attempting|retrying)/i.test(l) && !/^=+\s*logs\s*=+$/i.test(l));
}

const AXE_PT: Record<string, string> = {
  "color-contrast": "contraste insuficiente entre texto e fundo (difícil de ler)",
  label: "campo de formulário sem rótulo (leitor de tela não sabe o que é)",
  "label-title-only": "campo identificado só por dica (title), sem rótulo visível",
  "button-name": "botão sem texto ou nome acessível",
  "link-name": "link sem texto ou nome acessível",
  "image-alt": "imagem sem texto alternativo (alt)",
  "input-image-alt": "botão de imagem sem texto alternativo",
  "aria-allowed-attr": "atributo ARIA usado onde não é permitido",
  "aria-required-attr": "atributo ARIA obrigatório ausente",
  "aria-valid-attr-value": "atributo ARIA com valor inválido",
  "aria-hidden-focus": "elemento escondido (aria-hidden) ainda recebe foco do teclado",
  "html-has-lang": "página sem idioma definido (atributo lang)",
  "valid-lang": "idioma da página/trecho inválido",
  "document-title": "página sem título (<title>)",
  "heading-order": "títulos (h1, h2…) fora de ordem",
  "page-has-heading-one": "página sem título principal (h1)",
  "landmark-one-main": "página sem região principal (main)",
  region: "conteúdo fora de regiões de página (header, main, footer)",
  "duplicate-id": "ids repetidos na página",
  "select-name": "lista de seleção sem rótulo",
  "frame-title": "iframe sem título",
  "meta-viewport": "zoom bloqueado no celular (meta viewport)",
  "scrollable-region-focusable": "área com rolagem inacessível pelo teclado",
  tabindex: "tabindex maior que zero (ordem do teclado confusa)",
  list: "lista (ul/ol) com estrutura inválida",
  listitem: "item de lista fora de uma lista",
};
const AXE_SEV: Record<string, string> = { critical: "crítico", serious: "sério", moderate: "moderado", minor: "leve" };
const AXE_RE = /^([a-z0-9-]+) \((critical|serious|moderate|minor)\): (\d+) elemento/i;

/** Achados do axe-core ("color-contrast (serious): 3 elemento(s)") em linguagem comum; null se não for esse formato. */
export function axePlain(parts: string[]): { lines: string[]; total: number; critical: number } | null {
  if (!parts.length) return null;
  const lines: string[] = [];
  let critical = 0;
  for (const p of parts) {
    const m = p.match(AXE_RE);
    if (!m) return null;
    const sev = m[2].toLowerCase();
    if (sev === "critical") critical++;
    lines.push(`${(AXE_PT[m[1]] || m[1]).replace(/^./, (c) => c.toUpperCase())} — ${AXE_SEV[sev]}, ${m[3]} elemento(s) [${m[1]}]`);
  }
  return { lines, total: parts.length, critical };
}

/** Seletor/locator do Playwright em português ("botão “Salvar”", "texto “Salvo com sucesso”", "campo “E-mail”"). */
export function humanLocator(raw: string): string | null {
  const r = clean(raw).replace(/^waiting for\s+/i, "").replace(/\.(first|last)\(\)/g, "").replace(/\s+to be visible.*$/i, "");
  const grab = (re: RegExp) => r.match(re)?.[1]?.trim();
  const role = r.match(/getByRole\(\s*['"](\w+)['"][^)]*?name:\s*(?:\/\^?\(?([^/|)]+)|['"]([^'"]+)['"])/i);
  if (role) {
    const kind: Record<string, string> = { button: "botão", link: "link", textbox: "campo", checkbox: "caixa de seleção", combobox: "lista de seleção", tab: "aba", menuitem: "item de menu", dialog: "janela" };
    return `${kind[role[1].toLowerCase()] || "elemento"} “${(role[2] || role[3] || "").trim()}”`;
  }
  const btn = grab(/button:has-text\(['"]([^'"]+)['"]\)/i) || grab(/getByRole\('button'[^)]*\)/i);
  if (btn) return `botão “${btn}”`;
  const link = grab(/\ba:has-text\(['"]([^'"]+)['"]\)/i);
  if (link) return `link “${link}”`;
  const label = grab(/getByLabel\(\s*['"]([^'"]+)['"]/i) || grab(/getByPlaceholder\(\s*['"]([^'"]+)['"]/i) || grab(/\[placeholder[*^]?=['"]?([^'"\]]+)/i);
  if (label) return `campo “${label}”`;
  const field = grab(/\[name=['"]?([^'"\]]+)['"]?\]/i) || grab(/^locator\(['"]#([\w-]+)['"]\)/i) || grab(/input#([\w-]+)/i);
  if (field) return `campo “${field}”`;
  const text = grab(/getByText\(\s*['"]([^'"]+)['"]/i) || grab(/text=["']?([^"'\)]+)["']?/i) || grab(/:has-text\(['"]([^'"]+)['"]\)/i);
  if (text) return `texto “${text}”`;
  if (/role=dialog|\.modal|dialog/i.test(r)) return "janela (modal)";
  if (/role=alert|toast|snackbar|alert/i.test(r)) return "mensagem de aviso na tela";
  return null;
}

/** Motivo da recusa da API, em português, lido do corpo da resposta (JSON de validação ou {message}). */
export function apiDetail(body?: string | null): string | undefined {
  const raw = clean(body || "");
  if (!raw) return undefined;
  const fields: string[] = [];
  let message: string | undefined;
  try {
    const j = JSON.parse(raw);
    message = typeof j?.message === "string" ? j.message : typeof j?.error === "string" ? j.error : undefined;
    for (const d of Array.isArray(j?.data) ? j.data : Array.isArray(j?.errors) ? j.errors : []) {
      const path = Array.isArray(d?.path) ? d.path.join(".") : d?.field || d?.property;
      if (!path) continue;
      const req = /required/i.test(String(d?.message)) || d?.received === "undefined";
      fields.push(req ? `campo “${path}” obrigatório não foi enviado` : `campo “${path}”: ${clip(String(d?.message || "inválido"), 50)}`);
    }
  } catch {
    // corpo cortado: tenta ler os pedaços
    for (const m of raw.matchAll(/"path"\s*:\s*\[\s*"([^"]+)"/g)) fields.push(/"message"\s*:\s*"Required"/.test(raw) ? `campo “${m[1]}” obrigatório não foi enviado` : `campo “${m[1]}” inválido`);
    message = raw.match(/"message"\s*:\s*"([^"]+)"/)?.[1];
  }
  if (fields.length) return clip([...new Set(fields)].slice(0, 2).join("; "), 110);
  return message ? clip(message, 110) : undefined;
}

export interface ApiProblem { method?: string; path: string; status: number; detail?: string }
/** Primeira chamada HTTP com erro (4xx/5xx), com o motivo quando a resposta foi capturada. */
export function apiProblem(input: Pick<BugInput, "networkErrors" | "netDetails">): ApiProblem | null {
  const det = (input.netDetails || []).find((d) => d.status >= 400);
  const net = (input.networkErrors || []).find((n) => n.status >= 400);
  const f = det || net;
  if (!f) return null;
  return { method: f.method, path: pathOf(f.url), status: f.status, detail: det ? apiDetail(det.responseBody) : undefined };
}
/** O problema é a chamada HTTP (e não outra coisa que só estava junto)? 5xx sempre; 4xx quando a mensagem do teste é só "HTTP 4xx em …". */
export function isNetworkLed(input: Pick<BugInput, "errorMessage" | "networkErrors" | "netDetails">): boolean {
  const ap = apiProblem(input);
  if (!ap) return false;
  if (ap.status >= 500) return true;
  const msg = clean(input.errorMessage || "");
  return !msg || /^HTTP\s+\d{3}\s+em\s/i.test(msg);
}
const callText = (a: ApiProblem) => `${a.method ? a.method + " " : ""}${a.path}`;

/** Sintoma curto (para o título) e descrição legível do estado atual. */
export function describeActual(input: Pick<BugInput, "errorMessage" | "consoleLogs" | "networkErrors" | "visualDiffPercent"> & { netDetails?: NetFailure[] }): { symptom: string; actual: string } {
  const msg = clean(input.errorMessage || "");
  const net = input.networkErrors || [];
  const logs = input.consoleLogs || [];
  const lines = meaningfulLines(msg);

  if (input.visualDiffPercent && !msg) {
    return { symptom: `tela ${input.visualDiffPercent}% diferente da versão aprovada`, actual: `A tela está ${input.visualDiffPercent}% diferente da versão aprovada (baseline visual), sem erro funcional.` };
  }
  const server = net.find((n) => n.status >= 500);
  if (server) {
    const more = net.filter((n) => n.status >= 500).length - 1;
    return {
      symptom: `${server.method ? server.method + " " : ""}${clip(pathOf(server.url), 50)} retorna ${server.status}`,
      actual: `O servidor respondeu HTTP ${server.status} em ${server.method ? server.method + " " : ""}${pathOf(server.url)}${more > 0 ? ` (e em mais ${more} chamada(s))` : ""}. A ação não conclui.`,
    };
  }
  const ap = apiProblem(input);
  if (ap && ap.status < 500 && isNetworkLed(input)) {
    return {
      symptom: `${callText(ap)} retorna ${ap.status}${ap.detail ? ` (${ap.detail})` : ""}`,
      actual: `A chamada ${callText(ap)} foi recusada com HTTP ${ap.status}${ap.detail ? `: ${ap.detail}` : ""}. A tela não carrega esse dado.`,
    };
  }
  if (/login autom[aá]tico falhou/i.test(msg)) {
    return { symptom: "login não concluiu", actual: lines.slice(0, 2).join(" ") || "O login automático não concluiu." };
  }
  // verificações do próprio robô (acessibilidade, responsividade, tempo…): "Esperado "", recebido "<achados>""
  const found = msg.match(/Esperado\s+"",\s+recebido\s+"([\s\S]*)"/);
  if (found && found[1].trim()) {
    const parts = found[1].split(" | ").map((x) => x.trim()).filter(Boolean);
    const axe = axePlain(parts.flatMap((x) => x.split("; ").map((y) => y.trim()).filter(Boolean)));
    if (axe) {
      return {
        symptom: `${axe.total} tipo(s) de problema${axe.critical ? `, ${axe.critical} crítico(s)` : ""}`,
        actual: `A verificação automática (axe-core, padrão WCAG) encontrou ${axe.total} tipo(s) de problema de acessibilidade${axe.critical ? `, ${axe.critical} crítico(s)` : ""}:\n${axe.lines.map((l) => `  - ${l}`).join("\n")}`,
      };
    }
    return { symptom: clip(parts[0], 70), actual: clip(parts.join("; "), 500) };
  }
  const http = msg.match(/p[aá]gina respondeu HTTP (\d{3})/i);
  if (http) return { symptom: `página respondeu HTTP ${http[1]}`, actual: `A página respondeu HTTP ${http[1]} ao ser aberta (esperado: abaixo de 400).` };
  // verificação do teste com mensagem própria ("Resultado esperado não ocorreu: Mensagem de sucesso é exibida")
  const expectedMsg = msg.match(/Resultado esperado não ocorreu:\s*([^\n]+)/);
  if (expectedMsg) {
    const what = clip(clean(expectedMsg[1]).replace(/[.]$/, ""), 100);
    return { symptom: `o esperado não aconteceu: ${clip(what.charAt(0).toLowerCase() + what.slice(1), 70)}`, actual: `Depois da ação do passo a passo, o sistema deveria mostrar: ${what}. O robô esperou e isso NÃO apareceu na tela (o resultado esperado do caso não aconteceu).` };
  }
  const errAfter = msg.match(/Houve erro na tela ao concluir[^\n]*\nExpected:[^\n]*\nReceived:\s*"?([^\n]+?)"?\s*$/m);
  if (errAfter) return { symptom: "erro na tela ao concluir a ação", actual: `A ação terminou com erro na tela: ${clip(errAfter[1], 300)}` };
  const timeout = msg.match(/Timeout (\d+)ms exceeded/i);
  if (timeout) {
    const secs = Math.round(Number(timeout[1]) / 1000);
    const raw = msg.match(/waiting for ([^\n]+)/i)?.[1] || msg.match(/locator\(([^)]*)\)/i)?.[0] || "";
    const human = humanLocator(raw);
    return {
      symptom: human ? `${human} não apareceu` : "elemento esperado não apareceu",
      actual: `Esperei ${secs} s pelo ${human ? human : "elemento esperado"}${raw ? ` (${clip(clean(raw), 140)})` : ""} e ele não apareceu na tela.`,
    };
  }
  const notVisible = msg.match(/(?:Texto|texto|Text)\s+["“]([^"”]+)["”]\s+(?:n[aã]o\b|not\b)/);
  if (notVisible) return { symptom: `texto “${clip(notVisible[1], 40)}” não apareceu`, actual: lines.slice(0, 2).join(" ") };
  const js = logs.find((l) => /typeerror|referenceerror|cannot read propert|undefined is not|uncaught|pageerror/i.test(l));
  if (js && (!lines.length || /expect|timeout/i.test(msg))) {
    return { symptom: "erro de JavaScript na tela", actual: `${lines[0] ? lines[0] + " " : ""}Também houve erro de JavaScript no console: ${clip(clean(js), 160)}` };
  }
  const first = lines[0] || "O teste falhou sem mensagem.";
  return { symptom: clip(first.replace(/^Error:\s*/i, ""), 70), actual: clip(lines.slice(0, 3).join(" "), 400) };
}

const VIEWPORT = /\b(celular|tablet)\s+(\d{3,4})×(\d{3,4})/gi;

/** Falha de celular/tablet? (script com auditoria responsiva, título do teste ou achado "celular 375×667: …") */
export function isMobileTest(testTitle?: string | null, script?: string | null, errorMessage?: string | null): boolean {
  return /auditResponsive\(/.test(script || "") || /\b(celular|mobile|tablet|responsiv)/i.test(testTitle || "") || /\b(celular|tablet)\s+\d{3,4}×\d{3,4}/i.test(errorMessage || "");
}

/** Tipo do teste para o título do bug ([PERFORMANCE], [ACESSIBILIDADE]…); null = teste funcional comum. */
export function testLabel(testTitle?: string | null, tags?: string[] | null, script?: string | null, errorMessage?: string | null): string | null {
  const t = (tags || []).map((x) => String(x).toLowerCase());
  const title = testTitle || "";
  if (isMobileTest(title, script, errorMessage) || t.includes("responsivo")) return "MOBILE";
  if (t.includes("seguranca") || t.includes("segurança") || /\bseguran[cç]a\b/i.test(title)) return "SEGURANÇA";
  if (t.includes("acessibilidade") || /acessibilidade/i.test(title) || /auditA11y\(/.test(script || "")) return "ACESSIBILIDADE";
  if (t.includes("performance") || /\bcarrega em at[eé]\b/i.test(title) || /measurePerf\(/.test(script || "")) return "PERFORMANCE";
  if (t.includes("api")) return "API";
  return null;
}

/**
 * Em que camada o problema aparece, para o título do bug: [BACK-END] (servidor devolveu 5xx), [API] (chamada com erro 4xx/de rede),
 * [FRONT-END] (erro de JavaScript, elemento ou texto que não apareceu na tela). null = não dá para dizer com segurança.
 */
export function layerLabel(input: Pick<BugInput, "errorMessage" | "consoleLogs" | "networkErrors" | "visualDiffPercent">): "BACK-END" | "API" | "FRONT-END" | null {
  const msg = clean(input.errorMessage || "");
  const net = input.networkErrors || [];
  const http = [...msg.matchAll(/HTTP\s+(\d{3})\s+em\s+/gi)].map((m) => Number(m[1]));
  if (net.some((n) => n.status >= 500 && ![502, 503, 504].includes(n.status)) || http.some((c) => c >= 500 && ![502, 503, 504].includes(c))) return "BACK-END";
  if (net.some((n) => n.status >= 400 && n.status < 500) || http.some((c) => c >= 400 && c < 500)) return "API";
  if (/Erro JS:|pageerror|Uncaught|TypeError|ReferenceError/i.test(msg) || (input.consoleLogs || []).some((l) => /uncaught|typeerror|referenceerror/i.test(String(l)))) return "FRONT-END";
  if (input.visualDiffPercent) return "FRONT-END";
  if (/waiting for (locator|selector)|Resultado esperado n[ãa]o ocorreu|strict mode violation|not found in the DOM|element is not/i.test(msg)) return "FRONT-END";
  return null;
}

/** Telas (largura×altura) citadas nos achados; sem achados, as duas medidas padrão do robô. */
function viewports(input: Pick<BugInput, "errorMessage">): { label: string; w: number; h: number }[] {
  const seen = new Map<string, { label: string; w: number; h: number }>();
  for (const m of clean(input.errorMessage || "").matchAll(VIEWPORT)) seen.set(`${m[2]}x${m[3]}`, { label: m[1].toLowerCase(), w: Number(m[2]), h: Number(m[3]) });
  return seen.size ? [...seen.values()] : [{ label: "celular", w: 375, h: 667 }, { label: "tablet", w: 768, h: 1024 }];
}

/** Endereço completo (clicável) de um arquivo em /uploads: a descrição do bug é texto e sai do app (Jira, PDF, QA Manager). */
export function absUrl(u: string): string {
  if (/^https?:\/\//i.test(u)) return u;
  const base = (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 3333}`).replace(/\/$/, "");
  return `${base}${u.startsWith("/") ? "" : "/"}${u}`;
}

/** Testes gerados dizem o resultado ESPERADO ("sem problemas graves"); no bug o título tem de dizer o PROBLEMA. */
export function asProblem(title: string): string {
  return title
    .replace(/ — carrega sem erros$/i, " — erro ao carregar")
    .replace(/ — sem problemas graves de acessibilidade$/i, " — problemas graves de acessibilidade")
    .replace(/ — sem valores quebrados no texto$/i, " — valores quebrados no texto");
}

function headOf(module: string | null | undefined, testTitle: string, kind: "falha" | "visual", label: string | null | undefined, problem: boolean): string {
  const t = clip(clean(testTitle), 90);
  return `[${moduleLabel(module)}] ${label ? `[${label}] ` : ""}${kind === "visual" ? "Regressão visual — " : ""}${problem ? asProblem(t) : t}`;
}

/** Parte estável do título (usada para não duplicar bug aberto do mesmo teste). */
export function bugTitleHead(module: string | null | undefined, testTitle: string, kind: "falha" | "visual" = "falha", label?: string | null): string {
  return headOf(module, testTitle, kind, label, true);
}

/** Início do título como era antes (bugs antigos continuam sendo reconhecidos e não duplicam). */
export function bugTitleHeads(module: string | null | undefined, testTitle: string, kind: "falha" | "visual" = "falha", label?: string | null): string[] {
  return [...new Set([headOf(module, testTitle, kind, label, true), headOf(module, testTitle, kind, label, false)])];
}

/** Título antigo ("[Módulo] [TIPO] teste — sintoma"): mantido só onde o título é a chave para não duplicar (permissões, dados do robô). */
export function legacyBugTitle(input: BugInput): string {
  const visualOnly = !!input.visualDiffPercent && !input.errorMessage;
  const head = bugTitleHead(input.module, input.testTitle, visualOnly ? "visual" : "falha", input.label || (input.mobile ? "MOBILE" : null));
  const { symptom } = describeActual(input);
  return clip(`${head} — ${symptom}`, 200);
}

const LAYERS = ["API", "FRONT-END", "BACK-END"];
const titlePrefix = (module: string | null | undefined, label?: string | null) => `${label ? `[${label}] ` : ""}${moduleLabel(module)} — `;

/** Começos possíveis do título novo para um teste (qualquer camada, pois ela pode mudar entre rodadas). Serve para reaproveitar o bug aberto. */
export function bugTitleStarts(module: string | null | undefined, kind: "falha" | "visual" = "falha", label?: string | null): string[] {
  const labels = !label || LAYERS.includes(label) ? [null, ...LAYERS] : [label];
  return labels.map((l) => `${titlePrefix(module, l)}${kind === "visual" ? "Regressão visual" : ""}`);
}

const ACTION_TITLE = /\b(cadastr\w*|cri(ar|a|e|ação)|edit\w*|exclu\w*|salv\w*|envi\w*|pré-cadastr\w*|alter\w*|atualiz\w*|remov\w*|adicion\w*|aprov\w*)\b/i;
/** Por que este bug merece conferência humana antes de ser tratado como defeito do sistema (lista vazia = achado firme). */
export function doubtReasons(i: { title: string; aiSuggested?: boolean; category?: string | null; script?: string | null; errorMessage?: string | null; networkErrors?: BugInput["networkErrors"]; netDetails?: NetFailure[] }): string[] {
  const out: string[] = [];
  if (i.aiSuggested) out.push("Caso sugerido pela IA: confirme se o resultado esperado do caso está correto.");
  if (i.category === "teste") out.push("O indício aponta para o próprio teste (seletor ou passo desatualizado), não para o sistema.");
  const acts = scriptActions(i.script);
  const onlyOpens = acts.length > 0 && acts.every((a) => /^Acessar /.test(a));
  if (onlyOpens && ACTION_TITLE.test(i.title) && !isNetworkLed({ errorMessage: i.errorMessage, networkErrors: i.networkErrors, netDetails: i.netDetails })) {
    out.push("O título promete uma ação (cadastrar, editar, salvar…), mas o teste só abriu a tela: o resultado pode não refletir o que o cenário diz.");
  }
  return out;
}

/** Título curto: [CAMADA] Módulo — o que falha. Falha de chamada vira "POST /rota retorna 400 (motivo)". */
export function bugTitle(input: BugInput): string {
  const visualOnly = !!input.visualDiffPercent && !input.errorMessage;
  const pre = titlePrefix(input.module, input.label || (input.mobile ? "MOBILE" : null));
  const { symptom } = describeActual(input);
  const dt = input.doubts?.length ? "[A CONFIRMAR] " : "";
  if (visualOnly) return clip(`${pre}${dt}Regressão visual: ${clip(clean(input.testTitle), 60)} (${symptom})`, 160);
  if (isNetworkLed(input)) return clip(`${pre}${dt}${symptom}`, 160);
  return clip(`${pre}${dt}${clip(asProblem(clean(input.testTitle)), 60)}: ${symptom}`, 180);
}

export function bugSteps(input: BugInput): string {
  const out: string[] = [];
  const steps = (input.steps || []).filter((s) => s && (s.action || s.expected));
  // o robô fez mais do que os passos escritos dizem (cliques, campos): usa o que ele realmente executou
  const fromScript = scriptActions(input.script);
  if (fromScript.length > steps.length) {
    const lead = /^(entrar|fazer login|login)/i.test(String(steps[0]?.action || "")) ? [String(steps[0].action).replace(/\.$/, "")] : [];
    const list = [...lead, ...fromScript.filter((a) => !lead.length || !/^acessar .*login/i.test(a))];
    return list.map((a, i) => `${i + 1}. ${a}`).join("\n");
  }
  let n = 1;
  const startsWithAccess = /^(acessar|abrir|ir para|navegar)/i.test(String(steps[0]?.action || ""));
  if (input.baseUrl && !startsWithAccess) out.push(`${n++}. Acessar ${input.baseUrl}${input.pageUrl && /^https?:/.test(input.pageUrl) ? "" : ""}`);
  if (!steps.length && input.pageUrl) out.push(`${n++}. Abrir ${input.pageUrl}`);
  const finalExpected = bugExpected(input);
  steps.forEach((s, i) => {
    const action = clean(s.action || "").replace(/\.$/, "");
    if (!action) return;
    const exp = s.expected ? clean(s.expected) : "";
    const dup = i === steps.length - 1 && exp === finalExpected; // o último esperado já aparece em "Como deveria ser"
    out.push(`${n++}. ${action}${exp && !dup ? `\n   Esperado neste passo: ${exp}` : ""}`);
  });
  if (!out.length) out.push(`1. Executar o cenário “${input.testTitle}”.`);
  return out.join("\n");
}

export function bugExpected(input: BugInput): string {
  if (input.visualDiffPercent && !input.errorMessage) return "A tela deve ficar igual à versão aprovada (baseline visual).";
  const last = [...(input.steps || [])].reverse().find((s) => s.expected);
  return last?.expected ? clean(last.expected) : `O cenário “${input.testTitle}” deve concluir sem erros.`;
}

export function bugActual(input: BugInput): string {
  return describeActual(input).actual;
}


/** Link para abrir a tela do bug: a tela onde falhou, senão sistema + caminho inicial, senão o 1º endereço acessado pelo script. */
export function accessLink(input: Pick<BugInput, "pageUrl" | "baseUrl" | "startPath" | "script">): string | null {
  if (input.pageUrl && /^https?:/i.test(input.pageUrl)) return input.pageUrl;
  const base = String(input.baseUrl || "").replace(/\/$/, "");
  const goto = scriptActions(input.script).find((a) => /^Acessar /.test(a))?.slice(8);
  const path = String(input.startPath || "") || goto || "";
  if (/^https?:/i.test(path)) return path;
  return base ? `${base}${path ? (path.startsWith("/") ? "" : "/") + path : ""}` : null;
}

/** Pré-condições: as do caso + o que o robô precisava (ambiente no ar, perfil logado). */
export function preconditionLines(input: Pick<BugInput, "preconditions" | "access" | "baseUrl">): string[] {
  const out: string[] = [];
  for (const l of String(input.preconditions || "").split(/\n|;|•/).map((x) => clean(x).replace(/^[-*\d.)\s]+/, "")).filter(Boolean).slice(0, 5)) out.push(l);
  if (input.access?.profile) out.push(`Estar logado com o perfil ${input.access.profile} (login em “Dados para testar”)`);
  else out.push("Estar logado no sistema");
  if (input.baseUrl) out.push(`Ambiente no ar: ${input.baseUrl}`);
  return out;
}

/** Primeira frase do resumo: deixa claro SE é problema de tela, de API ou de servidor, e o que aconteceu. */
function summaryLine(input: BugInput, symptom: string): string {
  const lbl = input.label || (input.mobile ? "MOBILE" : null);
  const ap = apiProblem(input);
  const page = input.pageUrl ? pathOf(input.pageUrl) : "";
  if (ap && isNetworkLed(input)) {
    const call = callText(ap);
    if (ap.status >= 500) return `Erro no servidor (back-end): a chamada ${call}${page ? `, feita ao abrir ${page},` : ""} respondeu HTTP ${ap.status}.${ap.detail ? ` ${ap.detail}.` : ""}`;
    return `Problema de API: a chamada ${call}${page ? `, feita ao abrir ${page},` : ""} foi recusada com HTTP ${ap.status}${ap.detail ? ` — ${ap.detail}` : ""}. ${ap.detail ? "Normalmente o front-end está enviando algo diferente do que a API espera." : "Confirme no corpo da resposta o que a API rejeitou."}`;
  }
  const LBL: Record<string, string> = { MOBILE: "Problema em tela de celular/tablet", PERFORMANCE: "Problema de desempenho (tempo de carregamento)", ACESSIBILIDADE: "Problema de acessibilidade (WCAG)", API: "Problema de API", "SEGURANÇA": "Problema de segurança", "FRONT-END": "Problema na tela (front-end)", "BACK-END": "Erro no servidor (back-end)" };
  return `${lbl ? `${LBL[lbl] || "Problema"}: ` : ""}${symptom.charAt(0).toUpperCase()}${symptom.slice(1)}${page ? `, na tela ${page}` : ""}.`;
}

/** Descrição enxuta: o que é, como reproduzir, esperado × atual, evidências e causa provável. */
export function bugDescription(input: BugInput): string {
  const sev = SEV[input.severity] || input.severity;
  const pri = PRI[input.priority] || input.priority;
  const mod = moduleLabel(input.module);
  const { symptom } = describeActual(input);
  const ctx: string[] = [`Módulo: ${mod}`];
  if (input.baseUrl) ctx.push(`Sistema: ${input.baseUrl}`);
  ctx.push(`Severidade: ${sev} (prioridade ${pri})`);
  if (input.mobile) ctx.push(`Telas: ${viewports(input).map((v) => `${v.label} ${v.w}×${v.h}`).join(", ")}`);
  if (input.runLabel) ctx.push(`Origem: ${input.runLabel}`);

  const ev: string[] = [];
  if (input.evidence?.screenshot) ev.push(`Print: ${absUrl(input.evidence.screenshot)}`);
  if (input.evidence?.diff) ev.push(`Comparação visual: ${absUrl(input.evidence.diff)}`);
  if (input.evidence?.video) ev.push(`Vídeo: ${absUrl(input.evidence.video)}`);
  const det = describeFailures((input.netDetails || []).filter((d) => d.status >= 400), 1);
  if (det.length) ev.push(`Chamada que falhou:\n${det[0].split("\n").map((l) => `  ${l}`).join("\n")}`);
  else {
    const net = (input.networkErrors || []).slice(0, 3).map((n) => `${n.method ? n.method + " " : ""}${pathOf(n.url)} → HTTP ${n.status}`);
    if (net.length) ev.push(`Chamadas com erro:\n${net.map((l) => `  - ${l}`).join("\n")}`);
  }
  if (input.harUrl) ev.push(`HAR (F12 → Network → Importar): ${absUrl(input.harUrl)}`);
  const logs = (input.consoleLogs || []).filter((l) => /error|erro|uncaught|typeerror|referenceerror/i.test(l)).slice(0, 1).map((l) => clip(clean(l), 200));
  if (logs.length && !isNetworkLed(input)) ev.push(`Erro no console: ${logs[0]}`);

  const acc = accessLines(input.access, input.testData, input.showSecrets);
  const parts: string[] = [];
  parts.push(`RESUMO\n${summaryLine(input, symptom)}${input.attempts && input.attempts > 1 ? ` Reproduzido em ${input.attempts} de ${input.attempts} tentativas.` : ""}\nCenário: “${clip(clean(input.testTitle), 110)}”\n${ctx.join(" · ")}`);
  if (input.doubts?.length) parts.push(`A CONFIRMAR PELO QA\n${input.doubts.map((d) => `- ${d}`).join("\n")}\nReproduza manualmente antes de tratar como defeito. Se não for defeito, feche o bug como "não é bug".`);
  const link = accessLink(input);
  if (link) parts.push(`LINK DE ACESSO\n${link}`);
  parts.push(`PRÉ-CONDIÇÕES\n${preconditionLines(input).map((l) => `- ${l}`).join("\n")}`);
  parts.push(`PASSOS PARA REPRODUZIR\n${bugSteps(input)}`);
  if (acc.length) parts.push(`DADOS PARA TESTAR (mesmos do robô)\n${acc.map((l) => `- ${l}`).join("\n")}`);
  parts.push(`COMO DEVERIA SER\n${bugExpected(input)}`);
  parts.push(`COMO ESTÁ\n${bugActual(input)}${input.category === "teste" ? "\nAtenção: o indício aponta para o próprio teste (seletor/passo desatualizado) — confirme antes de tratar como defeito do sistema." : ""}`);
  if (ev.length) parts.push(`EVIDÊNCIAS\n${ev.map((e) => (e.startsWith("  ") ? e : `- ${e}`)).join("\n")}`);
  const meas = measureSection(input.measure);
  if (meas) parts.push(meas);
  if (input.probableCause) parts.push(`CAUSA PROVÁVEL E ONDE INVESTIGAR\n${shortCause(input.probableCause)}`);
  if (input.suggestedFix) parts.push(`SUGESTÃO\n${clip(clean(input.suggestedFix).replace(/\s*\n+\s*/g, " "), 260)}`);
  parts.push("— QA Autopilot. Achado automático: reproduza manualmente antes de corrigir ou fechar.");
  return parts.join("\n\n");
}

/** Causa provável sem o "Indícios / Onde investigar / Confiança" repetidos: só o parágrafo principal e a primeira pista. */
function shortCause(text: string): string {
  const t = clean(text);
  const main = t.split(/\n\s*\n/)[0];
  const first = t.match(/Onde investigar primeiro:\s*\n?\s*1\.\s*([^\n]+)/i)?.[1];
  const conf = t.match(/Confiança:\s*(\p{L}+)/iu)?.[1];
  return clip(main.replace(/\s*\n+\s*/g, " "), 380) + (first ? `\nInvestigar primeiro: ${clip(first, 160)}` : "") + (conf ? `\nConfiança: ${conf}.` : "");
}
