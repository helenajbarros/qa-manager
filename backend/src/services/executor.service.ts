import { markFailure } from "./failure-marker";
import { installWriteGuard, isAuthUrl, isReadLikeUrl } from "./write-guard";
import { runA11yAudit, runPerfMeasure, runResponsiveAudit } from "./page-audit.service";
import { captureFailure, isRelevantFailure, NetFailure } from "./network-evidence";
import { readMailbox } from "./mailbox.service";
import { patchContext } from "./browser-compat";
import { suggestForFailure } from "./selector-healing.service";
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import os from "os";
import { performLogin, AuthConfig } from "./exploratory.service";
import { broadcastFrame } from "./live-stream.service";
import { validateAutomationScript, formatValidationError } from "./script-safety.service";
import { collectMeasure, Measure } from "./screen-measure";
import { captureEntry, failedEntry, finalizeLog, isDataOk, toMeasureCall, MAX_BODIES, MAX_ENTRIES, NetEntry } from "./network-log";

// Sessão logada reaproveitada entre execuções: sistemas com limite de tentativas de login (ex.: 10 a cada 15 min)
// bloqueavam o robô na 11ª execução e o resto da rodada falhava por "login", não por bug.
const SESSION_TTL_MS = 10 * 60 * 1000;
const sessionCache = new Map<string, { state: any; at: number }>();
const sessionKey = (a: AuthConfig) => `${a.loginUrl}|${a.username}`;
export const clearSessionCache = () => sessionCache.clear();

/**
 * Agente Executor — roda um script de automação Playwright real contra
 * o baseUrl do projeto e devolve o resultado (passou/falhou), duração,
 * um screenshot final como evidência, e também:
 *   - um print tirado logo após a tentativa de login automático (sucesso
 *     ou falha), pra você conseguir DIAGNOSTICAR onde travou
 *   - uma "filmstrip": um print depois de CADA passo do script
 *   - modo "ver ao vivo" (live: true): transmite a tela em tempo real via
 *     WebSocket usando o CDP Screencast do próprio Chrome — o navegador
 *     continua 100% headless (sem precisar de tela nenhuma, VNC, X11 ou
 *     WSLg), então funciona igual em qualquer máquina/sistema operacional,
 *     inclusive num servidor na nuvem no futuro.
 *
 * Contrato do script: é o CORPO de uma função async que já recebe no escopo:
 *   - page: Playwright Page (o browser já abriu, sem navegar ainda)
 *   - expect(valor): helper com .toContain(x) / .toBe(x)
 *   - BASE_URL: string com a URL alvo do projeto
 *   - stepShot(rótulo): tira um print imediato, rotulado, pra filmstrip
 *
 * Exemplo de automationScript válido:
 *   await page.goto(BASE_URL);
 *   await page.click('text=Entrar');
 *   await stepShot('depois de clicar em Entrar');
 */

interface ExecuteParams {
  automationScript: string;
  baseUrl?: string;
  testCaseId: string;
  auth?: AuthConfig; // login automático do projeto (Projetos → Editar → Login automático)
  live?: boolean; // transmite a execução ao vivo via WebSocket (CDP Screencast)
  executionId?: string; // necessário quando live=true, identifica o canal de transmissão
  /** "always" (padrão): guarda o vídeo de TODA execução; "failed": só se falhar; "never": nunca. */
  videoMode?: VideoMode;
  /** Pausa (ms) entre ações. Padrão: 250 ao vivo, 0 fora dele. */
  slowMo?: number;
  /** conferência: POST/PUT/PATCH/DELETE (exceto login) são bloqueados e respondidos com sucesso simulado */
  noWrites?: boolean;
}

export type VideoMode = "always" | "failed" | "never";

export function resolveVideoMode(requested?: unknown): VideoMode {
  const v = String(requested ?? process.env.VIDEO_MODE ?? "always").toLowerCase();
  return v === "failed" || v === "never" ? v : "always";
}

/** Apaga vídeos mais antigos que VIDEO_RETENTION_DAYS (padrão 14; 0 = nunca apagar). */
export function pruneOldVideos(dir = VIDEOS_DIR, now = Date.now()): number {
  const days = Number(process.env.VIDEO_RETENTION_DAYS ?? 14);
  if (!days || days < 0) return 0;
  let removed = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      try {
        if (now - fs.statSync(full).mtimeMs > days * 86400000) {
          fs.unlinkSync(full);
          removed++;
        }
      } catch {}
    }
  } catch {}
  return removed;
}

interface StepScreenshot {
  label: string;
  url: string;
}

interface ExecuteResult {
  status: "PASSED" | "FAILED";
  durationMs: number;
  evidenceUrl?: string;
  screenshotPath?: string;
  /** print do ERRO com marcação em vermelho de onde ocorreu (só quando o teste falha e deu para marcar) */
  markedUrl?: string;
  loginScreenshotUrl?: string;
  stepScreenshots: StepScreenshot[];
  videoUrl?: string; // conforme o modo de vídeo (padrão: toda execução)
  errorMessage?: string;
  /** endereço da tela em que o teste terminou/falhou (sem parâmetros de busca) */
  pageUrl?: string;
  consoleLogs: string[];
  /** detalhe das chamadas de rede que falharam (sem segredos) */
  networkDetails?: NetFailure[];
  /** o que a tela recebeu (chamadas de dados e parâmetros decodificados); sem corpos de resposta */
  measure?: Measure | null;
  /** rede da execução (como a aba Network): chamadas, status, corpos mascarados */
  networkLog?: NetEntry[];
  networkErrors: { url: string; status: number; method?: string }[];
}

export function expectHelper(actual: unknown, message?: string) {
  // com mensagem própria ("Resultado esperado não ocorreu: …") o erro sai nesse formato, que o redator de bugs reconhece
  const fail = (plain: string, expected?: unknown) => {
    throw new Error(message ? `${message}\n\nExpected: ${expected === undefined ? "ok" : String(expected)}\nReceived: ${String(actual)}` : plain);
  };
  return {
    toContain(expected: unknown) {
      if (!String(actual).includes(String(expected))) fail(`Esperado que "${actual}" contivesse "${expected}"`, expected);
    },
    toBe(expected: unknown) {
      if (actual !== expected) fail(`Esperado "${expected}", recebido "${actual}"`, expected);
    },
    // toMatch(/regex/) ou toMatch('texto') — usado nas verificações de URL
    // geradas pelo Agente Gravador.
    toMatch(expected: RegExp | string) {
      const ok = expected instanceof RegExp ? expected.test(String(actual)) : String(actual).includes(expected);
      if (!ok) fail(`Esperado que "${actual}" combinasse com ${expected}`, expected);
    },
    toBeTruthy() {
      if (!actual) fail(`Esperado um valor verdadeiro, recebido "${actual}"`, "valor verdadeiro");
    },
    // expect(locator).toBeVisible() — espera até 5 s o elemento ficar visível
    async toBeVisible() {
      const loc = actual as { waitFor?: (o: { state: string; timeout: number }) => Promise<void> };
      try {
        if (!loc || typeof loc.waitFor !== "function") throw new Error("não é um elemento");
        await loc.waitFor({ state: "visible", timeout: 5000 });
      } catch {
        throw new Error(message ? `${message}\n\nExpected: visível\nReceived: não apareceu` : "Esperado que o elemento ficasse visível, mas não apareceu");
      }
    },
  };
}

// Limites (configuráveis por ambiente): sem eles, um script travado prende o
// worker da fila pra sempre.
const EXECUTION_TIMEOUT_MS = Number(process.env.EXECUTION_TIMEOUT_MS || 5 * 60 * 1000);
const ACTION_TIMEOUT_MS = Number(process.env.ACTION_TIMEOUT_MS || 15 * 1000);

// Nomes que o script NÃO pode alcançar: entram como parâmetros "undefined"
// na função gerada, sombreando os globais do Node.
const BLOCKED_GLOBALS = ["process", "require", "module", "exports", "global", "globalThis", "Buffer"];

const UPLOADS_DIR = path.join(__dirname, "..", "..", "uploads", "executions");
const VIDEOS_DIR = path.join(__dirname, "..", "..", "uploads", "videos");
const UPLOADS_PUBLIC_PATH = "/uploads/executions";
// Fora da pasta uploads de propósito — nunca deve ficar acessível por
// HTTP, e é limpa a cada execução (vídeo só "sobe" pra VIDEOS_DIR se o
// teste falhar; se passar, o arquivo temporário é descartado).
const TEMP_VIDEO_DIR = path.join(os.tmpdir(), "qa-autopilot-video-tmp");

/** login/sessão/logout continuam passando na conferência */
export { isReadLikeUrl, isAuthUrl };

export async function executeTestCase({
  automationScript,
  baseUrl,
  testCaseId,
  auth,
  live,
  executionId,
  videoMode,
  slowMo,
  noWrites,
}: ExecuteParams): Promise<ExecuteResult> {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(VIDEOS_DIR, { recursive: true });
  fs.mkdirSync(TEMP_VIDEO_DIR, { recursive: true });
  pruneOldVideos();
  const mode = resolveVideoMode(videoMode);

  const start = Date.now();

  // Barra scripts que tentam sair do navegador (process, require, eval…)
  // ANTES de abrir qualquer coisa — ver script-safety.service.ts.
  const safety = validateAutomationScript(automationScript);
  if (!safety.ok) {
    return {
      status: "FAILED",
      durationMs: Date.now() - start,
      stepScreenshots: [],
      errorMessage: formatValidationError(safety),
      consoleLogs: [],
      networkErrors: [],
    };
  }

  let status: "PASSED" | "FAILED" = "PASSED";
  let errorMessage: string | undefined;

  // SEMPRE headless — não precisa de tela nenhuma, nem no modo "ver ao
  // vivo" (esse usa o CDP Screencast, que funciona com o navegador
  // invisível). É o que torna isso portável entre máquinas/SOs, sem
  // depender de VcXsrv/WSLg nem de nenhum servidor gráfico.
  const browser = await chromium.launch({
    args: ["--disable-dev-shm-usage"],
    // ao vivo, um respiro entre ações ajuda a acompanhar (ajustável)
    slowMo: slowMo != null ? Math.max(0, Math.min(Number(slowMo) || 0, 3000)) || undefined : live ? 250 : undefined,
  });
  // Grava vídeo da execução inteira num diretório temporário — só é
  // promovido pra evidência de verdade (uploads/videos) se o teste
  // falhar. Se passar, o arquivo é descartado no final.
  // viewport bem largo (1920x1080) pra qualquer site responsivo mostrar
  // o layout de desktop de verdade — sem isso, o Playwright usa um
  // padrão estreito (1280x720) e sites com menu lateral escondem o menu
  // achando que é uma tela pequena, tanto na automação quanto nos prints
  // de evidência de um bug.
  const cached = auth ? sessionCache.get(sessionKey(auth)) : undefined;
  const reuse = !!cached && Date.now() - cached.at < SESSION_TTL_MS;
  const context = await patchContext(
    await browser.newContext({
      recordVideo: { dir: TEMP_VIDEO_DIR },
      viewport: { width: 1920, height: 1080 },
      ...(reuse ? { storageState: cached!.state } : {}),
    })
  );

  // Login automático (se o projeto tiver configurado) — roda ANTES do
  // script do caso de teste, no mesmo contexto, então a sessão (cookies)
  // já está pronta quando o script do caso de teste começar a navegar.
  const consoleLogs: string[] = [];
  let loginFailed = false;
  let loginScreenshotUrl: string | undefined;
  if (auth && reuse) {
    consoleLogs.push("[login automático] sessão reutilizada (sem novo login)");
  } else if (auth) {
    const loginResult = await performLogin(context, auth, {
      dir: UPLOADS_DIR,
      publicPath: UPLOADS_PUBLIC_PATH,
    });
    consoleLogs.push(`[login automático] ${loginResult.message}`);
    loginScreenshotUrl = loginResult.screenshotUrl;
    if (loginResult.message.startsWith("Login realizado")) {
      sessionCache.set(sessionKey(auth), { state: await context.storageState().catch(() => undefined), at: Date.now() });
      if (!sessionCache.get(sessionKey(auth))!.state) sessionCache.delete(sessionKey(auth));
    }
    // Se o login não deu certo, rodar o resto do script só produz um
    // erro confuso lá na frente (ex: timeout num elemento que só existe
    // depois de logado). Melhor parar aqui com uma mensagem clara — o
    // print de login já mostra visualmente onde travou.
    if (!loginResult.message.startsWith("Login realizado") && !loginResult.noLoginForm) {
      loginFailed = true;
      status = "FAILED";
      errorMessage = `Login automático falhou, o teste não foi executado: ${loginResult.message}`;
    }
  }

  if (noWrites) {
    await installWriteGuard(context, (m) => consoleLogs.push(m));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT_MS);
  page.setDefaultNavigationTimeout(ACTION_TIMEOUT_MS * 2);

  // Modo "ver ao vivo": CDP Screencast — pede pro próprio Chrome (mesmo
  // headless) ir mandando fotogramas JPEG conforme a página muda, e a
  // gente repassa cada um via WebSocket pra quem estiver assistindo.
  let stopScreencast: (() => Promise<void>) | undefined;
  if (live && executionId) {
    let currentCdp: import("playwright").CDPSession | undefined;
    const showOnLive = async (p: import("playwright").Page) => {
      if (currentCdp) {
        await currentCdp.send("Page.stopScreencast").catch(() => {});
        currentCdp.detach().catch(() => {});
      }
      const cdp = await context.newCDPSession(p);
      currentCdp = cdp;
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 60,
        maxWidth: 1920,
        maxHeight: 1080,
        everyNthFrame: 1,
      });
      cdp.on("Page.screencastFrame", (frame: any) => {
        broadcastFrame(executionId, frame.data);
        cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
      });
    };
    try {
      await showOnLive(page);
      // Aba nova durante o teste: a transmissão passa a mostrar ela.
      context.on("page", (p) => {
        showOnLive(p).catch(() => {});
        p.on("close", () => {
          const open = context.pages().filter((x) => !x.isClosed());
          const last = open[open.length - 1];
          if (last) showOnLive(last).catch(() => {});
        });
      });
      stopScreencast = async () => {
        await currentCdp?.send("Page.stopScreencast").catch(() => {});
      };
    } catch (err) {
      // se o screencast falhar por qualquer motivo, a execução segue
      // normal — só sem transmissão ao vivo, sem quebrar o teste.
      consoleLogs.push(`[ver ao vivo] Não consegui iniciar a transmissão: ${(err as Error).message}`);
    }
  }

  // Agente Investigador: captura tudo que acontece durante a execução para
  // poder explicar a causa provável se o teste falhar.
  const networkErrors: { url: string; status: number; method?: string }[] = [];
  const netDetails: NetFailure[] = [];
  const netPending: Promise<void>[] = [];
  // rede da execução: todas as chamadas (até 150; corpos só de fetch/XHR, até 60, e só em memória até o fim)
  const netEntries: NetEntry[] = [];
  const netEntryPending: Promise<void>[] = [];
  let netSeq = 0;
  let netBodies = 0;

  const watchPage = (p: import("playwright").Page) => {
    p.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") {
        consoleLogs.push(`[${msg.type()}] ${msg.text()}`);
      }
    });
    p.on("requestfailed", (req) => {
      if (netEntries.length + netEntryPending.length < MAX_ENTRIES) netEntries.push(failedEntry(++netSeq, req.method(), req.url(), req.resourceType(), req.failure()?.errorText || ""));
    });
    p.on("pageerror", (err) => {
      consoleLogs.push(`[erro JS] ${err.message}`);
    });
    p.on("response", (res) => {
      if (netEntries.length + netEntryPending.length < MAX_ENTRIES) {
        const rt = res.request().resourceType();
        const wantBody = (rt === "fetch" || rt === "xhr") && netBodies < MAX_BODIES;
        if (wantBody) netBodies++;
        netEntryPending.push(captureEntry(res as any, ++netSeq, wantBody).then((e) => { netEntries.push(e); }).catch(() => {}));
      }
      if (res.status() >= 400) {
        networkErrors.push({ url: res.url(), status: res.status(), method: res.request().method() });
        // detalhe (cabeçalhos, tempo, trecho do corpo) só das chamadas que importam, limitado a 12 por execução
        if (netDetails.length + netPending.length < 12 && isRelevantFailure(res.status(), res.request().resourceType())) {
          netPending.push(captureFailure(res).then((d) => { netDetails.push(d); }).catch(() => {}));
        }
      }
    });
  };
  watchPage(page);
  // Abas abertas pelo próprio teste (target=_blank, window.open): mesmos limites e mesma observação.
  context.on("page", (p) => {
    p.setDefaultTimeout(ACTION_TIMEOUT_MS);
    p.setDefaultNavigationTimeout(ACTION_TIMEOUT_MS * 2);
    watchPage(p);
  });
  // A aba "ativa" para prints é a aberta mais recente (mesma regra da gravação).
  const activePage = () => {
    const open = context.pages().filter((x) => !x.isClosed());
    return open[open.length - 1] || page;
  };

  // "Filmstrip": cada chamada de stepShot(rótulo) dentro do script tira
  // um print imediato e guarda com o rótulo — é isso que dá visibilidade
  // tela-a-tela de como a execução foi andando (fica valendo mesmo fora
  // do modo ao vivo, como histórico permanente).
  const stepScreenshots: StepScreenshot[] = [];
  let stepCounter = 0;
  async function stepShot(label: string): Promise<void> {
    stepCounter++;
    try {
      const fileName = `${testCaseId}-step${stepCounter}-${Date.now()}.png`;
      const filePath = path.join(UPLOADS_DIR, fileName);
      await activePage().screenshot({ path: filePath, fullPage: true });
      stepScreenshots.push({ label, url: `${UPLOADS_PUBLIC_PATH}/${fileName}` });
    } catch {
      // se a página estiver navegando/fechada nesse instante, só pula esse print
    }
  }

  if (!loginFailed) {
    let timer: NodeJS.Timeout | undefined;
    try {
      // eslint-disable-next-line no-new-func
      const run = new Function(
        "page",
        "expect",
        "BASE_URL",
        "stepShot",
        "auditA11y",
        "measurePerf",
        "auditResponsive",
        "lerEmail",
        ...BLOCKED_GLOBALS,
        `"use strict"; return (async () => { ${automationScript}\n })();`
      );
      const execution = run(
        page,
        expectHelper,
        baseUrl,
        stepShot,
        () => runA11yAudit(activePage()),
        () => runPerfMeasure(activePage()),
        (w: number, h: number) => runResponsiveAudit(activePage(), Number(w), Number(h)),
        (email: string, timeoutMs?: number) => readMailbox(browser, String(email), timeoutMs)
      );
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Tempo limite de ${Math.round(EXECUTION_TIMEOUT_MS / 1000)}s excedido — o teste foi interrompido.`)),
          EXECUTION_TIMEOUT_MS
        );
      });
      // se o timeout ganhar, o script continua "solto" até o browser fechar;
      // o catch evita um unhandledRejection quando ele falhar por isso.
      execution.catch(() => {});
      await Promise.race([execution, timeout]);
    } catch (err: any) {
      status = "FAILED";
      errorMessage = err?.message || "Erro desconhecido durante a execução";
      // elemento não encontrado: sugere seletores parecidos (nada é alterado sozinho)
      const hint = await suggestForFailure(activePage(), errorMessage || "").catch(() => null);
      if (hint) errorMessage += `\n${hint}`;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (stopScreencast) await stopScreencast();

  let pageUrl: string | undefined;
  try {
    const u = new URL(activePage().url());
    if (/^https?:$/.test(u.protocol)) pageUrl = u.origin + u.pathname + (u.hash && u.hash.startsWith("#/") ? u.hash.split("?")[0] : "");
  } catch {
    /* sem URL */
  }
  const fileName = `${testCaseId}-${Date.now()}.png`;
  const filePath = path.join(UPLOADS_DIR, fileName);
  let evidenceUrl: string | undefined;
  let screenshotPath: string | undefined;
  let markedUrl: string | undefined;
  try {
    await activePage().screenshot({ path: filePath, fullPage: true });
    evidenceUrl = `${UPLOADS_PUBLIC_PATH}/${fileName}`;
    screenshotPath = filePath;
    // texto visível da tela final: a IA "juíza" lê isso para conferir o resultado esperado (arquivo ao lado do print)
    try {
      const txt: string = await activePage().evaluate(() => (document.body?.innerText || "").slice(0, 8000));
      fs.writeFileSync(filePath + ".txt", txt, "utf8");
    } catch {
      /* sem texto: a IA não julga esse teste */
    }
    // print do erro com a marcação de onde ocorreu (cópia à parte: o print limpo segue valendo para comparação e baseline)
    if (status === "FAILED") {
      try {
        const marked = await markFailure(activePage(), errorMessage || "");
        if (marked) {
          const markedName = fileName.replace(/\.png$/, "-marcado.png");
          await activePage().screenshot({ path: path.join(UPLOADS_DIR, markedName), fullPage: true });
          await marked.cleanup();
          markedUrl = `${UPLOADS_PUBLIC_PATH}/${markedName}`;
        }
      } catch {
        /* sem marcação: o print limpo continua */
      }
    }
  } catch {
    // se a página já tiver fechado/quebrado, seguimos sem evidência
  }

  // Fecha o contexto — é isso que finaliza a gravação do vídeo em disco.
  // Só depois disso o arquivo temporário existe de verdade.
  let videoUrl: string | undefined;
  try {
    const video = page.video();
    await context.close();
    if (video) {
      const tempPath = await video.path();
      if (mode === "always" || (mode === "failed" && status === "FAILED")) {
        const videoFileName = `${testCaseId}-${Date.now()}.webm`;
        const destPath = path.join(VIDEOS_DIR, videoFileName);
        fs.renameSync(tempPath, destPath);
        videoUrl = `/uploads/videos/${videoFileName}`;
      } else {
        fs.unlink(tempPath, () => {}); // modo do vídeo diz pra não guardar — descarta
      }
    }
  } catch {
    // se algo falhar salvando/descartando o vídeo, não deve derrubar o
    // resultado do teste — só seguimos sem vídeo
  }

  await Promise.allSettled(netPending);
  // no máximo 5 s esperando o fim das leituras de rede: nunca atrasa o resultado do teste
  await Promise.race([Promise.allSettled(netEntryPending), new Promise<void>((r) => setTimeout(r, 5000))]);
  const measure = (() => { try { return collectMeasure(netEntries.filter(isDataOk).map(toMeasureCall)); } catch { return null; } })();
  const networkLog = (() => { try { return finalizeLog(netEntries); } catch { return undefined; } })();
  await browser.close();

  return {
    status,
    networkDetails: netDetails,
    measure,
    networkLog,
    durationMs: Date.now() - start,
    evidenceUrl,
    screenshotPath,
    markedUrl,
    loginScreenshotUrl,
    stepScreenshots,
    videoUrl,
    errorMessage,
    pageUrl,
    consoleLogs,
    networkErrors,
  };
}