import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { CDPSession } from "playwright";
import jwt from "jsonwebtoken";

/**
 * Transmite os fotogramas do CDP Screencast (ver executor.service.ts e
 * recorder.service.ts) pra qualquer navegador conectado — via WebSocket
 * puro, sem VNC, sem X11, sem VcXsrv/WSLg, sem depender de nada do
 * sistema operacional. Funciona igual em qualquer máquina (Windows/Mac/
 * Linux) e é a mesma arquitetura que serviria pra uma versão hospedada
 * na nuvem no futuro — só troca "localhost" pelo domínio do servidor.
 *
 * Também faz o caminho INVERSO: quando a sessão é uma gravação (Agente
 * Gravador), recebe eventos de mouse/teclado/texto/atalhos do navegador de
 * quem está assistindo e injeta eles de volta no navegador real (headless)
 * via CDP — é isso que permite "controlar remotamente" o Chrome sem nenhuma
 * tela física envolvida.
 *
 * A TRADUÇÃO "mensagem do cliente → comandos do Chrome" fica em
 * `translateRemoteMessage`, uma função pura (sem rede, sem navegador), pra
 * poder ser testada de forma automática.
 */

export const REMOTE_VIEWPORT = { width: 1920, height: 1080 };

// Códigos "estilo Windows" que o Chrome espera pra executar de verdade a
// ação de teclas especiais via CDP (sem isso, Backspace/Delete/Enter/
// setas chegam como evento mas não fazem nada).
const VIRTUAL_KEY_CODES: Record<string, number> = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Escape: 27,
  " ": 32,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Insert: 45,
  Delete: 46,
  F1: 112, F2: 113, F3: 114, F4: 115, F5: 116, F6: 117,
  F7: 118, F8: 119, F9: 120, F10: 121, F11: 122, F12: 123,
};

// Atalhos de edição: o Chrome executa pelo NOME do comando ("selectAll",
// "undo"…), que funciona igual em Windows/Mac e não depende de o sistema
// operacional do servidor ter área de transferência.
const SHORTCUTS: Record<string, { key: string; code: string; vk: number }> = {
  selectAll: { key: "a", code: "KeyA", vk: 65 },
  undo: { key: "z", code: "KeyZ", vk: 90 },
  redo: { key: "y", code: "KeyY", vk: 89 },
  cut: { key: "x", code: "KeyX", vk: 88 },
  copy: { key: "c", code: "KeyC", vk: 67 },
  paste: { key: "v", code: "KeyV", vk: 86 },
};

export const MAX_TEXT_LENGTH = 100_000;

export type CdpCommand = { method: string; params: Record<string, unknown> };

export type RemoteAction =
  | { kind: "cdp"; commands: CdpCommand[] }
  | { kind: "copy"; cut: boolean }
  | { kind: "ping"; t: number }
  | { kind: "ignore" };

function num(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length <= max ? value : undefined;
}

function virtualKeyFor(key: string | undefined): number | undefined {
  if (!key) return undefined;
  if (VIRTUAL_KEY_CODES[key] !== undefined) return VIRTUAL_KEY_CODES[key];
  if (key.length === 1) {
    const upper = key.toUpperCase();
    if (/^[A-Z0-9]$/.test(upper)) return upper.charCodeAt(0);
  }
  return undefined;
}

/**
 * Converte uma mensagem enviada pelo navegador de quem assiste em comandos
 * do Chrome (CDP). Valida e limita tudo: a mensagem vem da rede.
 */
export function translateRemoteMessage(msg: any): RemoteAction {
  if (!msg || typeof msg !== "object") return { kind: "ignore" };

  switch (msg.type) {
    case "ping":
      return { kind: "ping", t: num(msg.t, 0, Number.MAX_SAFE_INTEGER, 0) };

    case "mouse": {
      const eventType = msg.eventType;
      if (!["mousePressed", "mouseReleased", "mouseMoved", "mouseWheel"].includes(eventType)) {
        return { kind: "ignore" };
      }
      const button = ["left", "middle", "right", "none"].includes(msg.button)
        ? msg.button
        : eventType === "mouseMoved"
        ? "none"
        : "left";
      const params: Record<string, unknown> = {
        type: eventType,
        x: num(msg.x, 0, REMOTE_VIEWPORT.width * 2, 0),
        y: num(msg.y, 0, REMOTE_VIEWPORT.height * 2, 0),
        button,
        buttons: num(msg.buttons, 0, 31, 0),
        clickCount: Math.round(num(msg.clickCount, 1, 3, 1)),
        modifiers: Math.round(num(msg.modifiers, 0, 15, 0)),
      };
      if (eventType === "mouseWheel") {
        params.deltaX = num(msg.deltaX, -3000, 3000, 0);
        params.deltaY = num(msg.deltaY, -3000, 3000, 0);
      }
      return { kind: "cdp", commands: [{ method: "Input.dispatchMouseEvent", params }] };
    }

    case "key": {
      const eventType = msg.eventType;
      if (!["keyDown", "keyUp", "rawKeyDown", "char"].includes(eventType)) return { kind: "ignore" };
      const key = str(msg.key, 32);
      const code = str(msg.code, 32);
      let text = str(msg.text, 8);
      // Enter só envia o formulário / quebra a linha se vier com o caractere "\r"
      if (eventType === "keyDown" && key === "Enter" && !text) text = "\r";
      const vk = virtualKeyFor(key);
      const params: Record<string, unknown> = {
        type: eventType,
        key,
        code,
        modifiers: Math.round(num(msg.modifiers, 0, 15, 0)),
        autoRepeat: !!msg.autoRepeat,
      };
      if (text) {
        params.text = text;
        params.unmodifiedText = text;
      }
      if (vk !== undefined) {
        params.windowsVirtualKeyCode = vk;
        params.nativeVirtualKeyCode = vk;
      }
      return { kind: "cdp", commands: [{ method: "Input.dispatchKeyEvent", params }] };
    }

    case "text":
    case "paste": {
      // Texto já "pronto" (acentos compostos, colar, emoji, AltGr…) entra de
      // uma vez no campo focado — é o jeito certo de digitar caracteres que
      // não têm uma tecla própria.
      const text = typeof msg.text === "string" ? msg.text.slice(0, MAX_TEXT_LENGTH) : "";
      if (!text) return { kind: "ignore" };
      return { kind: "cdp", commands: [{ method: "Input.insertText", params: { text } }] };
    }

    case "shortcut": {
      const spec = SHORTCUTS[msg.name];
      if (!spec) return { kind: "ignore" };
      const base = {
        key: spec.key,
        code: spec.code,
        modifiers: 2, // Ctrl
        windowsVirtualKeyCode: spec.vk,
        nativeVirtualKeyCode: spec.vk,
      };
      return {
        kind: "cdp",
        commands: [
          { method: "Input.dispatchKeyEvent", params: { ...base, type: "rawKeyDown", commands: [msg.name] } },
          { method: "Input.dispatchKeyEvent", params: { ...base, type: "keyUp" } },
        ],
      };
    }

    case "copy":
      return { kind: "copy", cut: !!msg.cut };

    default:
      return { kind: "ignore" };
  }
}

// Lê o texto selecionado na página remota (inclusive dentro de <input> e <textarea>).
const SELECTION_EXPRESSION = `(function () {
  var a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && typeof a.selectionStart === 'number' && a.selectionStart !== a.selectionEnd) {
    return a.value.substring(a.selectionStart, a.selectionEnd);
  }
  var s = window.getSelection();
  return s ? s.toString() : '';
})()`;

/**
 * O WebSocket não passa pelo authMiddleware das rotas HTTP, então ele mesmo
 * confere o token JWT (enviado em ?token=). Sem isso, qualquer pessoa que
 * descobrisse um id de sessão poderia assistir a tela — e, numa gravação,
 * CONTROLAR o navegador do servidor. Devolve o id do usuário ou null.
 */
export function authenticateLiveRequest(
  rawUrl: string,
  secret: string | undefined = process.env.JWT_SECRET
): { userId: string } | null {
  if (!secret) return null;
  try {
    const token = new URL(rawUrl || "", "http://localhost").searchParams.get("token");
    if (!token) return null;
    const payload = jwt.verify(token, secret) as { sub?: string };
    return { userId: String(payload.sub ?? "") };
  } catch {
    return null;
  }
}

export function isAuthorizedLiveRequest(rawUrl: string, secret: string | undefined = process.env.JWT_SECRET): boolean {
  return authenticateLiveRequest(rawUrl, secret) !== null;
}

interface InputTarget {
  cdp: CDPSession;
  ownerId?: string;
}

const viewersByExecution = new Map<string, Set<WebSocket>>();
// Só sessões de GRAVAÇÃO registram um CDPSession aqui — execuções normais
// (só assistir, sem controlar) nunca aparecem neste mapa.
const inputTargets = new Map<string, InputTarget>();
// Guarda o último fotograma de cada sessão — sem isso, quem conecta
// DEPOIS que a transmissão já começou fica com a tela preta até algo mudar
// na página gravada, porque o CDP só manda fotograma novo quando há repintura.
const lastFrameByExecution = new Map<string, string>();
const lastStatusByExecution = new Map<string, unknown>();

async function runAction(action: RemoteAction, target: InputTarget, ws: WebSocket): Promise<void> {
  if (action.kind === "ping") {
    ws.send(JSON.stringify({ type: "pong", t: action.t }));
    return;
  }
  if (action.kind === "cdp") {
    for (const command of action.commands) {
      await target.cdp.send(command.method as any, command.params as any);
    }
    return;
  }
  if (action.kind === "copy") {
    const result: any = await target.cdp.send("Runtime.evaluate", {
      expression: SELECTION_EXPRESSION,
      returnByValue: true,
    } as any);
    const text = typeof result?.result?.value === "string" ? result.result.value : "";
    ws.send(JSON.stringify({ type: "clipboard", text, cut: action.cut }));
    if (action.cut && text) {
      await runAction(translateRemoteMessage({ type: "shortcut", name: "cut" }), target, ws);
    }
  }
}

export function setupLiveStreamServer(httpServer: Server) {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws/live", maxPayload: 1024 * 1024 });

  // Derruba conexões "mortas" (aba fechada sem avisar, rede caiu).
  const heartbeat = setInterval(() => {
    for (const client of wss.clients as Set<WebSocket & { isAlive?: boolean }>) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 30_000);
  heartbeat.unref();
  wss.on("close", () => clearInterval(heartbeat));

  wss.on("connection", (rawWs, req) => {
    const ws = rawWs as WebSocket & { isAlive?: boolean };
    const auth = authenticateLiveRequest(req.url || "");
    if (!auth) {
      ws.close(1008, "Não autorizado");
      return;
    }
    const url = new URL(req.url || "", "http://localhost");
    const executionId = url.searchParams.get("executionId");
    if (!executionId) {
      ws.close();
      return;
    }

    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });

    if (!viewersByExecution.has(executionId)) {
      viewersByExecution.set(executionId, new Set());
    }
    viewersByExecution.get(executionId)!.add(ws);

    // Manda o último fotograma e o último status conhecidos na hora, pra
    // não ficar com tela preta esperando a próxima repintura.
    const lastFrame = lastFrameByExecution.get(executionId);
    if (lastFrame) ws.send(JSON.stringify({ type: "frame", data: lastFrame }));
    const lastStatus = lastStatusByExecution.get(executionId);
    if (lastStatus) ws.send(JSON.stringify({ type: "status", ...(lastStatus as object) }));

    // Processa as mensagens UMA POR VEZ, na ordem em que chegaram: sem isso,
    // teclas digitadas rápido podiam chegar ao Chrome fora de ordem.
    let chain: Promise<void> = Promise.resolve();
    let pending = 0;

    ws.on("message", (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return; // mensagem malformada — ignora
      }
      const action = translateRemoteMessage(msg);
      if (action.kind === "ignore") return;

      const target = inputTargets.get(executionId);
      if (action.kind === "ping") {
        ws.send(JSON.stringify({ type: "pong", t: action.t }));
        return;
      }
      if (!target) return; // não é uma sessão de gravação — só assistir
      if (target.ownerId && target.ownerId !== auth.userId) return; // não é a sua gravação

      // Fila cheia (rede mais rápida que o Chrome): descarta só movimentos de
      // mouse, nunca teclas nem cliques.
      const isMove = msg.type === "mouse" && msg.eventType === "mouseMoved";
      if (isMove && pending > 50) return;

      pending++;
      chain = chain
        .then(() => runAction(action, target, ws))
        .catch(() => {
          /* o Chrome pode ter fechado no meio — ignora e segue */
        })
        .then(() => {
          pending--;
        });
    });

    ws.on("close", () => {
      viewersByExecution.get(executionId)?.delete(ws);
    });
  });
}

export function broadcastFrame(executionId: string, base64Jpeg: string): void {
  lastFrameByExecution.set(executionId, base64Jpeg);

  const clients = viewersByExecution.get(executionId);
  if (!clients || clients.size === 0) return;

  const payload = JSON.stringify({ type: "frame", data: base64Jpeg });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

/** Envia o estado da gravação (pausada, nº de ações, parte atual…) a quem assiste. */
export function broadcastStatus(executionId: string, status: Record<string, unknown>): void {
  lastStatusByExecution.set(executionId, status);
  const clients = viewersByExecution.get(executionId);
  if (!clients || clients.size === 0) return;
  const payload = JSON.stringify({ type: "status", ...status });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

export function registerInputTarget(executionId: string, cdp: CDPSession, ownerId?: string): void {
  inputTargets.set(executionId, { cdp, ownerId });
}

export function unregisterInputTarget(executionId: string): void {
  inputTargets.delete(executionId);
}

export function clearExecutionViewers(executionId: string): void {
  const clients = viewersByExecution.get(executionId);
  if (clients) {
    for (const ws of clients) ws.close();
  }
  viewersByExecution.delete(executionId);
  inputTargets.delete(executionId);
  lastFrameByExecution.delete(executionId);
  lastStatusByExecution.delete(executionId);
}
