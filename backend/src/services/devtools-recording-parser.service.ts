/**
 * Importa uma gravação exportada do "Recorder" nativo do Chrome DevTools
 * (F12 → Recorder → gravar → Export as JSON) — ferramenta oficial do
 * Google, já vem instalada em qualquer Chrome, sem precisar de nenhuma
 * biblioteca extra nem infraestrutura de controle remoto.
 *
 * Formato de referência: https://developer.chrome.com/docs/devtools/recorder
 */

import { js } from "./recording-builder.service";

export interface ParsedStep {
  action: string;
  expected: string;
}

interface DevToolsStep {
  type: string;
  url?: string;
  selectors?: (string | string[])[];
  value?: string;
  key?: string;
  // O Chrome às vezes grava o título real da página alcançada logo após
  // um passo de navegação — quando presente, é ouro pra montar uma
  // verificação final de verdade (em vez de uma checagem vazia).
  assertedEvents?: { type: string; url?: string; title?: string }[];
}

interface DevToolsRecording {
  title?: string;
  steps: DevToolsStep[];
}


// A gravação do DevTools guarda várias opções de seletor por passo
// (CSS, aria, xpath, texto) como estratégias de fallback — pegamos a
// primeira que conseguirmos traduzir num seletor Playwright válido.
function pickSelector(selectors?: (string | string[])[]): string | null {
  if (!selectors || selectors.length === 0) return null;

  for (const entry of selectors) {
    const candidates = Array.isArray(entry) ? entry : [entry];
    for (const raw of candidates) {
      if (!raw) continue;
      if (raw.startsWith("xpath/")) {
        return `xpath=${raw.slice("xpath/".length)}`;
      }
      if (raw.startsWith("aria/")) {
        return `text=${raw.slice("aria/".length)}`; // aproximação razoável
      }
      if (raw.startsWith("text/")) {
        return `text=${raw.slice("text/".length)}`;
      }
      if (raw.startsWith("pierce/")) {
        return raw.slice("pierce/".length);
      }
      // Sobrou um seletor CSS "normal" (#id, .classe, tag[attr=...] etc.)
      return raw;
    }
  }
  return null;
}

function humanizeSelector(selector: string): string {
  return selector.replace(/^xpath=/, "").replace(/^text=/, "").slice(0, 60);
}

export function parseDevToolsRecording(
  raw: string,
  baseUrl?: string
): { steps: ParsedStep[]; automationScript: string } {
  let recording: DevToolsRecording;
  try {
    recording = JSON.parse(raw);
  } catch {
    return {
      steps: [{ action: "[Erro] O arquivo colado não é um JSON válido", expected: "" }],
      automationScript: "// JSON inválido — cole o conteúdo exportado do DevTools Recorder.\nexpect(await page.title()).toContain('');",
    };
  }

  if (!recording.steps || recording.steps.length === 0) {
    return {
      steps: [{ action: "[Gravação vazia] Nenhum passo encontrado no arquivo", expected: "" }],
      automationScript: "// Nenhum passo encontrado.\nexpect(await page.title()).toContain('');",
    };
  }

  const steps: ParsedStep[] = [];
  const scriptLines: string[] = [];
  // Vai sendo atualizado a cada navegação — no final, é o melhor palpite
  // de "onde a gravação deveria terminar", usado na verificação final.
  let lastKnownTitle: string | undefined;
  let lastKnownUrl: string | undefined;

  for (const step of recording.steps) {
    let action: ParsedStep | null = null;
    let command: string | null = null;

    switch (step.type) {
      case "navigate": {
        const url = step.url || "";
        lastKnownUrl = url;
        const assertedTitle = step.assertedEvents?.find((e) => e.title)?.title;
        if (assertedTitle) lastKnownTitle = assertedTitle;
        action = { action: `Acessar ${url}`, expected: "Página carregada" };
        if (baseUrl && url.startsWith(baseUrl)) {
          const rest = url.slice(baseUrl.length);
          command = rest ? `await page.goto(BASE_URL + ${js(rest)});` : `await page.goto(BASE_URL);`;
        } else {
          command = `await page.goto(${js(url)});`;
        }
        break;
      }
      case "click":
      case "doubleClick": {
        const sel = pickSelector(step.selectors);
        if (!sel) break;
        const label = humanizeSelector(sel);
        action = { action: `Clicar em "${label}"`, expected: "Ação realizada" };
        command = `await page.click(${js(sel)});`;
        break;
      }
      case "change": {
        const sel = pickSelector(step.selectors);
        if (!sel) break;
        const label = humanizeSelector(sel);
        const value = step.value ?? "";
        action = { action: `Preencher "${label}" com "${value}"`, expected: "Campo preenchido" };
        command = `await page.fill(${js(sel)}, ${js(value)});`;
        break;
      }
      case "keyDown": {
        // Só Enter/Tab/Escape importam pro fluxo (enviar formulário, fechar
        // modal); letras soltas já vêm no passo "change" do campo.
        if (step.key === "Enter" || step.key === "Escape" || step.key === "Tab") {
          action = { action: `Pressionar ${step.key}`, expected: "Ação realizada" };
          command = `await page.keyboard.press(${js(step.key)});`;
        }
        break;
      }
      case "waitForElement": {
        const sel = pickSelector(step.selectors);
        if (!sel) break;
        action = { action: `Esperar "${humanizeSelector(sel)}" aparecer`, expected: "Elemento visível" };
        command = `await page.waitForSelector(${js(sel)});`;
        break;
      }
      default:
        break; // setViewport e outros passos de metadado não viram passo de teste
    }

    if (action && command) {
      steps.push(action);
      const label = action.action.slice(0, 100);
      scriptLines.push(`${command}\nawait stepShot(${js(label)});`);
    }
  }

  if (steps.length === 0) {
    return {
      steps: [{ action: "[Gravação sem passos reconhecidos] Revise o arquivo exportado", expected: "" }],
      automationScript: "// Nenhum passo reconhecido no arquivo.\nexpect(true).toBe(false); // gravação sem passos — nada a verificar de verdade",
    };
  }

  // Verificação final de VERDADE: usa o título real (quando o Chrome
  // gravou um), ou pelo menos a URL final esperada — evita a checagem
  // vazia de antes, que passava sempre, não importa o que acontecesse.
  let finalCheck: string;
  if (lastKnownTitle) {
    finalCheck = `expect(await page.title()).toBe(${js(lastKnownTitle)});`;
  } else if (lastKnownUrl) {
    const urlPart = baseUrl && lastKnownUrl.startsWith(baseUrl) ? lastKnownUrl.slice(baseUrl.length) : lastKnownUrl;
    finalCheck = `expect(page.url()).toContain(${js(urlPart || lastKnownUrl)});`;
  } else {
    finalCheck = `// Sem título/URL final capturados na gravação — sem verificação automática de destino.`;
  }

  return {
    steps,
    automationScript: scriptLines.join("\n\n") + "\n\n" + finalCheck,
  };
}