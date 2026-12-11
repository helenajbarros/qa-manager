import { randomUUID } from "crypto";
import { patchContext } from "./browser-compat";
import { chromium, Browser, BrowserContext, Page, CDPSession } from "playwright";
import { broadcastFrame, broadcastStatus, registerInputTarget, unregisterInputTarget, clearExecutionViewers } from "./live-stream.service";
import { performLogin, AuthConfig } from "./exploratory.service";
import { recorderPageScript } from "./recorder-page-script";

/**
 * Agente Gravador — versão própria, sem depender do `playwright codegen`
 * nem de VcXsrv/WSLg. Funciona assim:
 *   1. Abre um Chrome headless de verdade (roda igual em qualquer SO)
 *   2. Se um login automático foi pedido, faz o login NESSA MESMA aba/
 *      contexto que vai continuar a gravação — diferente da tentativa
 *      anterior (que logava numa aba separada e tentava "transferir" a
 *      sessão via storageState), aqui não existe transferência nenhuma:
 *      cookies, localStorage E sessionStorage continuam intactos porque
 *      é literalmente a mesma página do início ao fim.
 *   3. Injeta um script na página que fica "de olho" nos cliques e
 *      preenchimentos que ACONTECEM nela
 *   4. Transmite a tela via CDP Screencast (mesmo mecanismo do "ver ao
 *      vivo" da execução automática — ver live-stream.service.ts)
 *   5. Recebe de volta, pelo mesmo canal, os cliques/teclas que você dá
 *      na imagem que está vendo no navegador, e injeta isso no Chrome
 *      real via CDP — é o "controle remoto" completo, 100% em rede.
 */

export interface RecordedAction {
  type: "goto" | "navigated" | "click" | "fill" | "check" | "select" | "press" | "part" | "newtab" | "tabclosed";
  selector?: string;
  label?: string;
  value?: string;
  url?: string;
  // texto visível da opção escolhida num <select> (só pra exibir no passo)
  optionLabel?: string;
  // campo de senha — o valor nunca é mostrado nos passos
  secret?: boolean;
  // seletor "frágil" (texto ou caminho CSS) — o sistema pede revisão
  fragile?: boolean;
  // milissegundos desde o início da gravação (usado pra reproduzir o ritmo)
  t?: number;
}

interface RecordingSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  actions: RecordedAction[];
  timeout?: NodeJS.Timeout;
  ownerId?: string;
  startedAt: number;
  // Pausada: você continua controlando o navegador (ex.: preparar um estado),
  // mas nada disso vira passo do teste.
  paused: boolean;
  pausedSince?: number;
  pausedTotalMs: number;
  urlWhenPaused?: string;
  parts: number;
  /** abas abertas (a última é a que aparece na tela) */
  tabs: Page[];
  closing: boolean;
}

const sessions = new Map<string, RecordingSession>();

// Uma gravação esquecida aberta mantém um Chrome inteiro vivo no servidor.
// Limites configuráveis por ambiente.
const MAX_SESSIONS = Number(process.env.RECORDER_MAX_SESSIONS || 3);
const SESSION_TTL_MS = Number(process.env.RECORDER_TTL_MINUTES || 30) * 60 * 1000;

export async function startRecording(
  url: string,
  auth?: AuthConfig,
  ownerId?: string
): Promise<{ sessionId: string; loginMessage?: string }> {
  if (sessions.size >= MAX_SESSIONS) {
    throw new Error(
      `Já existem ${sessions.size} gravações abertas (limite ${MAX_SESSIONS}). Encerre uma delas antes de iniciar outra.`
    );
  }
  // id imprevisível: quem souber o id consegue assistir/controlar a sessão
  // (a conexão também exige token — ver live-stream.service.ts)
  const sessionId = `rec-${randomUUID()}`;

  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  const context = await patchContext(await browser.newContext({ viewport: { width: 1920, height: 1080 } }));
  const page = await context.newPage();

  const session: RecordingSession = {
    browser,
    context,
    page,
    cdp: null as unknown as CDPSession, // preenchido logo abaixo
    actions: [],
    ownerId,
    startedAt: Date.now(),
    paused: false,
    pausedTotalMs: 0,
    parts: 0,
    tabs: [page],
    closing: false,
  };
  sessions.set(sessionId, session);

  try {
    return await setupSession(sessionId, session, url, auth);
  } catch (err) {
    // Algo falhou no meio (Chrome não abriu, página caiu…): não deixa um
    // navegador "fantasma" ocupando uma das vagas de gravação.
    await stopRecording(sessionId).catch(() => {});
    throw err;
  }
}

async function setupSession(
  sessionId: string,
  session: RecordingSession,
  url: string,
  auth?: AuthConfig
): Promise<{ sessionId: string; loginMessage?: string }> {
  const { context, page } = session;

  // Login automático (se pedido) — ANTES de injetar a captura de ações,
  // porque isso é um passo de setup, não algo que o usuário "fez" — não
  // deve virar um passo gravado no caso de teste final.
  let loginMessage: string | undefined;
  if (auth) {
    const loginResult = await performLogin(context, auth);
    loginMessage = loginResult.message;
  }

  // Função exposta pro script injetado poder "avisar" o backend Node
  // toda vez que algo relevante acontece em QUALQUER aba do contexto.
  await context.exposeFunction("__qaRecordAction", (action: RecordedAction) => {
    pushAction(sessionId, action);
  });

  // Roda em TODA página nova (inclusive abas novas e depois de navegações):
  // captura cliques, preenchimentos, seleções e Enter, com o melhor seletor
  // possível (ver recorder-page-script.ts).
  await context.addInitScript(recorderPageScript);

  await page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => {});
  pushAction(sessionId, { type: "goto", url });

  watchNavigation(sessionId, session, page);
  page.on("close", () => onTabClosed(sessionId, session, page));
  await showTab(sessionId, session, page);

  // Aba nova (link com target=_blank, window.open…): grava o evento e passa a
  // mostrar/controlar a nova aba. Quando ela fecha, volta pra anterior.
  context.on("page", (p) => {
    if (session.closing) return;
    session.tabs.push(p);
    p.on("close", () => onTabClosed(sessionId, session, p));
    watchNavigation(sessionId, session, p, "about:blank");
    // Espera um instante: o clique que abriu a aba precisa chegar ANTES deste aviso.
    setTimeout(() => {
      if (!session.closing) pushAction(sessionId, { type: "newtab", url: p.url() });
    }, 300);
    showTab(sessionId, session, p).catch(() => {});
  });

  session.timeout = setTimeout(() => {
    console.warn(`[gravador] Sessão ${sessionId} encerrada automaticamente após ${SESSION_TTL_MS / 60000} minutos.`);
    stopRecording(sessionId).catch(() => {});
  }, SESSION_TTL_MS);
  session.timeout.unref?.();

  broadcastSessionStatus(sessionId);
  return { sessionId, loginMessage };
}


// Registra navegações da aba (consequência de cliques/Enter) como "aguardar a página".
function watchNavigation(sessionId: string, session: RecordingSession, p: Page, initialUrl?: string): void {
  let lastUrl = initialUrl ?? p.url();
  p.on("framenavigated", (frame) => {
    if (frame !== p.mainFrame()) return;
    const newUrl = frame.url();
    if (newUrl === lastUrl) return;
    lastUrl = newUrl;
    if (newUrl === "about:blank") return;
    if (session.paused || session.closing) return; // pausada: a navegação não vira passo
    // Navegações DEPOIS da primeira são consequência de uma ação — viram
    // "aguardar chegar nessa página", e não um novo goto (que recarregaria a
    // página e quebraria apps de página única).
    pushAction(sessionId, { type: "navigated", url: newUrl });
  });
}

// Passa a transmitir (e aceitar mouse/teclado) a aba indicada.
async function showTab(sessionId: string, session: RecordingSession, p: Page): Promise<void> {
  const old = session.cdp;
  if (old) {
    await old.send("Page.stopScreencast").catch(() => {});
    old.detach().catch(() => {});
  }
  const cdp = await session.context.newCDPSession(p);
  session.cdp = cdp;
  session.page = p;
  registerInputTarget(sessionId, cdp, session.ownerId);
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 60,
    maxWidth: 1920,
    maxHeight: 1080,
    everyNthFrame: 1,
  });
  cdp.on("Page.screencastFrame", (frame: any) => {
    broadcastFrame(sessionId, frame.data);
    cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  });
  broadcastSessionStatus(sessionId);
}

function onTabClosed(sessionId: string, session: RecordingSession, p: Page): void {
  session.tabs = session.tabs.filter((t) => t !== p);
  if (session.closing || session.page !== p) return;
  const previous = session.tabs[session.tabs.length - 1];
  if (!previous) return;
  setTimeout(() => {
    if (!session.closing) pushAction(sessionId, { type: "tabclosed" });
  }, 300);
  showTab(sessionId, session, previous).catch(() => {});
}

// ---- estado, pausa e partes ---------------------------------------------

export interface RecordingInfo {
  active: boolean;
  /** hora do servidor no envio — o front calcula o cronômetro sem depender do relógio dele */
  now: number;
  paused: boolean;
  startedAt: number;
  pausedSince?: number;
  pausedTotalMs: number;
  actions: number;
  parts: number;
  tabs: number;
}

function infoOf(session: RecordingSession): RecordingInfo {
  return {
    active: true,
    now: Date.now(),
    paused: session.paused,
    startedAt: session.startedAt,
    pausedSince: session.pausedSince,
    pausedTotalMs: session.pausedTotalMs,
    // "part" é só um marcador — não conta como ação do usuário
    actions: session.actions.filter((a) => a.type !== "part").length,
    parts: session.parts,
    tabs: session.tabs.length,
  };
}

function broadcastSessionStatus(sessionId: string): void {
  const session = sessions.get(sessionId);
  if (session) broadcastStatus(sessionId, { ...infoOf(session) });
}

function pushAction(sessionId: string, action: RecordedAction): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  // Pausada: ignora tudo (a captura dentro da página continua rodando).
  if (session.paused) return;
  session.actions.push({ ...action, t: Date.now() - session.startedAt - session.pausedTotalMs });
  broadcastSessionStatus(sessionId);
}

export class RecordingAccessError extends Error {}

function getOwned(sessionId: string, ownerId?: string): RecordingSession {
  const session = sessions.get(sessionId);
  if (!session) throw new RecordingAccessError("Gravação não encontrada (talvez já tenha sido encerrada).");
  if (session.ownerId && ownerId && session.ownerId !== ownerId) {
    throw new RecordingAccessError("Esta gravação pertence a outro usuário.");
  }
  return session;
}

export function getRecordingInfo(sessionId: string, ownerId?: string): RecordingInfo {
  return infoOf(getOwned(sessionId, ownerId));
}

/** Pausa/retoma a gravação. Ao retomar numa página diferente, registra um "ir para" pra manter o teste coerente. */
export function setRecordingPaused(sessionId: string, paused: boolean, ownerId?: string): RecordingInfo {
  const session = getOwned(sessionId, ownerId);
  if (paused === session.paused) return infoOf(session);

  if (paused) {
    session.paused = true;
    session.pausedSince = Date.now();
    session.urlWhenPaused = session.page.url();
  } else {
    session.pausedTotalMs += Date.now() - (session.pausedSince || Date.now());
    session.paused = false;
    session.pausedSince = undefined;
    const current = session.page.url();
    if (current && current !== "about:blank" && current !== session.urlWhenPaused) {
      // Durante a pausa você foi pra outra página: o script precisa começar daqui.
      pushAction(sessionId, { type: "goto", url: current });
    }
    session.urlWhenPaused = undefined;
  }
  broadcastSessionStatus(sessionId);
  return infoOf(session);
}

/** Marca o início de uma nova "parte" (ex.: "Login", "Criar bug") na gravação. */
export function markRecordingPart(sessionId: string, name: string, ownerId?: string): RecordingInfo {
  const session = getOwned(sessionId, ownerId);
  const clean = (name || "").replace(/\s+/g, " ").trim().slice(0, 80) || `Parte ${session.parts + 2}`;
  session.parts++;
  // O marcador guarda a URL atual: se a parte for salva separada, o teste dela
  // começa nessa página.
  pushAction(sessionId, { type: "part", label: clean, url: session.page.url() });
  return infoOf(session);
}

export function isRecordingActive(sessionId: string): boolean {
  return sessions.has(sessionId);
}

export async function stopRecording(
  sessionId: string,
  ownerId?: string
): Promise<{ actions: RecordedAction[]; finalTitle: string; finalUrl: string }> {
  const session = sessions.get(sessionId);
  if (session && ownerId && session.ownerId && session.ownerId !== ownerId) {
    throw new RecordingAccessError("Esta gravação pertence a outro usuário.");
  }
  if (!session) return { actions: [], finalTitle: "", finalUrl: "" };
  if (session.timeout) clearTimeout(session.timeout);
  session.closing = true;

  try {
    await session.cdp.send("Page.stopScreencast");
  } catch {
    // já pode ter fechado sozinho — sem problema
  }
  unregisterInputTarget(sessionId);
  clearExecutionViewers(sessionId);

  // Captura o título real da tela onde a gravação terminou — usado pra
  // montar uma verificação final de VERDADE no script (confirma que a
  // execução automática termina no mesmo lugar que você terminou
  // gravando), em vez de uma checagem vazia que nunca falha.
  const finalTitle = await session.page.title().catch(() => "");
  const finalUrl = session.page.url();

  const actions = session.actions;
  await session.context.close().catch(() => {});
  await session.browser.close().catch(() => {});
  sessions.delete(sessionId);

  return { actions, finalTitle, finalUrl };
}
