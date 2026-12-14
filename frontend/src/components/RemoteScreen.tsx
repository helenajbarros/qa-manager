import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tela remota: mostra o Chrome do servidor (CDP Screencast) e manda de volta
 * mouse e teclado. Usada na gravação ao vivo (TestCases) e na janela separada.
 *
 * Entrada de texto:
 *  - letras/números/símbolos ASCII e teclas especiais → eventos de tecla reais;
 *  - acentos (~ ´ ^ `), ç, AltGr, IME, emoji → texto pronto (insertText);
 *  - Ctrl+A/Z/Y/X, Ctrl+C (copia pro SEU computador), Ctrl+V (cola do SEU computador).
 */

const REMOTE_W = 1920;
const REMOTE_H = 1080;

export interface RecordingInfo {
  active?: boolean;
  now?: number;
  paused?: boolean;
  startedAt?: number;
  pausedSince?: number;
  pausedTotalMs?: number;
  actions?: number;
  parts?: number;
  tabs?: number;
}

interface Props {
  wsUrl: string; // já com ?executionId=&token=
  /** false = só assistir (execução ao vivo) */
  interactive?: boolean;
  onStatus?: (info: RecordingInfo) => void;
  className?: string;
}

function modifiersOf(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): number {
  return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export default function RemoteScreen({ wsUrl, interactive = true, onStatus, className }: Props) {
  const [frame, setFrame] = useState<string | null>(null);
  const [conn, setConn] = useState<"connecting" | "open" | "closed">("connecting");
  const [latency, setLatency] = useState<number | null>(null);
  const [info, setInfo] = useState<RecordingInfo | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  const handledRef = useRef(false);
  const lastMoveRef = useRef(0);
  const lastWheelRef = useRef(0);
  const draggingRef = useRef(false);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 1800);
  }, []);

  const send = useCallback(
    (payload: object) => {
      if (!interactive) return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    },
    [interactive]
  );

  // Conexão + reconexão automática
  useEffect(() => {
    let closedByUs = false;
    let retries = 0;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;

    const connect = () => {
      setConn("connecting");
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      ws.onopen = () => {
        retries = 0;
        setConn("open");
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
        }, 2000);
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "frame") setFrame(`data:image/jpeg;base64,${msg.data}`);
          else if (msg.type === "pong") setLatency(Math.max(0, Date.now() - Number(msg.t)));
          else if (msg.type === "status") {
            const { type: _t, ...rest } = msg;
            setInfo(rest);
            if (typeof rest.now === "number") setClockOffset(rest.now - Date.now());
            onStatusRef.current?.(rest);
          } else if (msg.type === "clipboard") {
            const text = String(msg.text ?? "");
            if (!text) return flash("Nada selecionado pra copiar");
            const done = () => flash(msg.cut ? "Recortado ✓" : "Copiado ✓");
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => flash("Não consegui copiar"));
            else flash("Seu navegador bloqueou a área de transferência");
          }
        } catch {
          // mensagem malformada — ignora
        }
      };
      ws.onclose = () => {
        window.clearInterval(pingTimer);
        if (closedByUs) return;
        setConn("closed");
        if (retries < 10) {
          retries++;
          retryTimer = window.setTimeout(connect, 1500);
        }
      };
      ws.onerror = () => ws.close();
    };
    connect();
    return () => {
      closedByUs = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      wsRef.current?.close();
    };
  }, [wsUrl, flash]);

  // Cronômetro
  useEffect(() => {
    if (!info?.startedAt) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, [info?.startedAt]);

  // Roda do mouse precisa de listener "não passivo" pra segurar a rolagem da página do app
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !interactive) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheelRef.current < 30) return;
      lastWheelRef.current = now;
      const p = toRemote(e.clientX, e.clientY);
      if (!p) return;
      const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
      send({ type: "mouse", eventType: "mouseWheel", x: p.x, y: p.y, deltaX: e.deltaX * scale, deltaY: e.deltaY * scale, modifiers: modifiersOf(e) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // Soltar o botão fora da tela termina o arrasto
  useEffect(() => {
    const up = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      const p = toRemote(e.clientX, e.clientY, true);
      if (p) send({ type: "mouse", eventType: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
    };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  });

  // Converte posição do mouse → pixel da página remota, descontando as faixas pretas (object-contain)
  function toRemote(clientX: number, clientY: number, clamp = false): { x: number; y: number } | null {
    const box = boxRef.current;
    if (!box) return null;
    const r = box.getBoundingClientRect();
    const scale = Math.min(r.width / REMOTE_W, r.height / REMOTE_H);
    const w = REMOTE_W * scale;
    const h = REMOTE_H * scale;
    const left = r.left + (r.width - w) / 2;
    const top = r.top + (r.height - h) / 2;
    let x = (clientX - left) / scale;
    let y = (clientY - top) / scale;
    const inside = x >= 0 && y >= 0 && x <= REMOTE_W && y <= REMOTE_H;
    if (!inside && !clamp) return null;
    x = Math.min(REMOTE_W, Math.max(0, x));
    y = Math.min(REMOTE_H, Math.max(0, y));
    return { x: Math.round(x), y: Math.round(y) };
  }

  const buttonName = (b: number) => (b === 2 ? "right" : b === 1 ? "middle" : "left");

  function onMouseDown(e: React.MouseEvent) {
    if (!interactive) return;
    const p = toRemote(e.clientX, e.clientY);
    keyRef.current?.focus();
    if (!p) return;
    e.preventDefault();
    if (e.button === 0) draggingRef.current = true;
    send({ type: "mouse", eventType: "mousePressed", x: p.x, y: p.y, button: buttonName(e.button), buttons: e.buttons, clickCount: Math.min(3, Math.max(1, e.detail || 1)), modifiers: modifiersOf(e) });
  }
  function onMouseUp(e: React.MouseEvent) {
    if (!interactive) return;
    if (e.button === 0) draggingRef.current = false;
    const p = toRemote(e.clientX, e.clientY, true);
    if (!p) return;
    send({ type: "mouse", eventType: "mouseReleased", x: p.x, y: p.y, button: buttonName(e.button), buttons: e.buttons, clickCount: Math.min(3, Math.max(1, e.detail || 1)), modifiers: modifiersOf(e) });
  }
  function onMouseMove(e: React.MouseEvent) {
    if (!interactive) return;
    const now = performance.now();
    if (now - lastMoveRef.current < 40) return;
    lastMoveRef.current = now;
    const p = toRemote(e.clientX, e.clientY);
    if (p) send({ type: "mouse", eventType: "mouseMoved", x: p.x, y: p.y, buttons: e.buttons, modifiers: modifiersOf(e) });
  }

  // ---- teclado ------------------------------------------------------------

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!interactive) return;
    const native = e.nativeEvent;
    // Composição (acento morto, IME): o texto final chega no compositionend
    if (composingRef.current || native.isComposing || e.key === "Process" || e.key === "Dead") return;

    const altGr = e.getModifierState && e.getModifierState("AltGraph");
    const ctrl = (e.ctrlKey || e.metaKey) && !altGr;
    handledRef.current = false;

    if (ctrl) {
      const k = e.key.toLowerCase();
      if (k === "v") return; // deixa o evento "paste" tratar (precisa da permissão do navegador)
      const map: Record<string, string> = { a: "selectAll", z: e.shiftKey ? "redo" : "undo", y: "redo" };
      if (map[k]) {
        e.preventDefault();
        handledRef.current = true;
        send({ type: "shortcut", name: map[k] });
        return;
      }
      if (k === "c" || k === "x") {
        e.preventDefault();
        handledRef.current = true;
        send({ type: "copy", cut: k === "x" });
        return;
      }
      // outros atalhos (Ctrl+F, Ctrl+Enter…) vão como tecla com modificador
      e.preventDefault();
      handledRef.current = true;
      send({ type: "key", eventType: "rawKeyDown", key: e.key, code: e.code, modifiers: modifiersOf(e), autoRepeat: e.repeat });
      return;
    }

    if (e.key.length === 1) {
      e.preventDefault();
      handledRef.current = true;
      const ascii = e.key.charCodeAt(0) < 128;
      if (ascii && !altGr) {
        send({ type: "key", eventType: "keyDown", key: e.key, code: e.code, text: e.key, modifiers: modifiersOf(e), autoRepeat: e.repeat });
      } else {
        send({ type: "text", text: e.key }); // ç, ã, é, @ via AltGr, €, emoji…
      }
      return;
    }

    if (e.key === "Unidentified") return; // teclado virtual: o "input" cuida

    // teclas especiais: Enter, Backspace, Delete, setas, Tab, Esc, F1–F12…
    e.preventDefault();
    handledRef.current = true;
    send({ type: "key", eventType: e.key === "Enter" ? "keyDown" : "rawKeyDown", key: e.key, code: e.code, modifiers: modifiersOf(e), autoRepeat: e.repeat });
  }

  function onKeyUp(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!interactive || composingRef.current) return;
    if (e.key.length === 1 && (e.key.charCodeAt(0) >= 128 || e.getModifierState?.("AltGraph"))) return;
    if (e.key === "Dead" || e.key === "Process" || e.key === "Unidentified") return;
    if ((e.ctrlKey || e.metaKey) && ["a", "z", "y", "x", "c", "v"].includes(e.key.toLowerCase())) return;
    e.preventDefault();
    send({ type: "key", eventType: "keyUp", key: e.key, code: e.code, modifiers: modifiersOf(e) });
  }

  function onInput(e: React.FormEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const value = el.value;
    el.value = "";
    if (!interactive || composingRef.current || handledRef.current || !value) return;
    send({ type: "text", text: value }); // teclado virtual / ditado por voz
  }

  function onCompositionStart() {
    composingRef.current = true;
  }
  function onCompositionEnd(e: React.CompositionEvent<HTMLTextAreaElement>) {
    composingRef.current = false;
    const text = e.data;
    e.currentTarget.value = "";
    if (interactive && text) send({ type: "text", text });
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (!interactive) return;
    e.preventDefault();
    const text = e.clipboardData.getData("text");
    if (!text) return flash("Área de transferência vazia");
    send({ type: "paste", text });
    flash(`Colado (${text.length} caracteres)`);
  }

  function sendFallback() {
    if (!fallbackText) return;
    send({ type: "paste", text: fallbackText });
    setFallbackText("");
    keyRef.current?.focus();
  }

  // ---- barra de status ------------------------------------------------------

  void tick;
  let elapsed: number | null = null;
  if (info?.startedAt) {
    const nowServer = Date.now() + clockOffset;
    const end = info.paused && info.pausedSince ? info.pausedSince : nowServer;
    elapsed = end - info.startedAt - (info.pausedTotalMs || 0);
  }
  const latencyColor = latency == null ? "text-slate-500" : latency < 150 ? "text-emerald-400" : latency < 400 ? "text-amber-400" : "text-red-400";

  return (
    <div className={className}>
      <div className="flex items-center gap-3 text-[11px] text-slate-400 mb-1.5 flex-wrap">
        <span className={conn === "open" ? "text-emerald-400" : conn === "connecting" ? "text-amber-400" : "text-red-400"}>
          ● {conn === "open" ? "Conectado" : conn === "connecting" ? "Conectando…" : "Desconectado (tentando reconectar)"}
        </span>
        <span className={latencyColor}>{latency == null ? "— ms" : `${latency} ms`}</span>
        {elapsed != null && (
          <span className={info?.paused ? "text-amber-400" : "text-red-400"}>
            {info?.paused ? "⏸ Pausado " : "⏺ "}
            {formatClock(elapsed)}
          </span>
        )}
        {info?.actions != null && <span>{info.actions} ação(ões)</span>}
        {info?.parts ? <span>{info.parts + 1} partes</span> : null}
        {info?.tabs && info.tabs > 1 ? <span className="text-sky-300">🗂 {info.tabs} abas (mostrando a mais recente)</span> : null}
        {toast && <span className="text-indigo-300">{toast}</span>}
      </div>

      <div
        ref={boxRef}
        className="relative w-full aspect-video bg-black rounded-lg border border-slate-700 overflow-hidden select-none"
        style={{ cursor: interactive ? "default" : "auto" }}
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onMouseMove={onMouseMove}
        onContextMenu={(e) => interactive && e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        {frame ? (
          <img src={frame} alt="Tela remota" className="w-full h-full object-contain pointer-events-none" draggable={false} />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-slate-600">Aguardando imagem…</div>
        )}
        {interactive && (
          <textarea
            ref={keyRef}
            className="absolute top-0 left-0 w-px h-px opacity-0"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            onInput={onInput}
            onPaste={onPaste}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
            aria-label="Entrada de teclado da tela remota"
          />
        )}
      </div>

      {interactive && (
        <div className="flex gap-2 mt-2">
          <input
            value={fallbackText}
            onChange={(e) => setFallbackText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendFallback()}
            placeholder="Texto difícil de digitar (acentos, emoji…)? Escreva aqui e envie pro campo selecionado"
            className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
          />
          <button onClick={sendFallback} className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 rounded-lg">
            Enviar texto
          </button>
        </div>
      )}
    </div>
  );
}
