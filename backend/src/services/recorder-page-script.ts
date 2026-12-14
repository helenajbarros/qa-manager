/**
 * Script injetado em TODA página durante a gravação (via addInitScript).
 *
 * IMPORTANTE: esta função roda DENTRO do navegador, serializada como texto
 * (`fn.toString()`), então precisa ser 100% autocontida — não pode usar nada
 * importado nem variáveis de fora dela. Por isso também não usa recursos que o
 * TypeScript transformaria em funções auxiliares.
 *
 * O que ela faz, em ordem de qualidade do seletor gerado:
 *   data-testid/data-test/data-cy/data-qa > id estável > name > aria-label >
 *   placeholder > papel+nome (botão/link) > texto exato > caminho CSS.
 * Os dois últimos marcam a ação como `fragile` (frágil) para o sistema avisar
 * "revise este seletor" em vez de esconder o problema.
 */
export function recorderPageScript(): void {
  const w = window as any;
  if (w.__qaRecorderInstalled) return;
  w.__qaRecorderInstalled = true;

  const TEST_ATTRS = ["data-testid", "data-test", "data-cy", "data-qa"];
  const INTERACTIVE =
    "button,a,input,select,textarea,label,summary,[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[role=checkbox],[role=switch],[data-testid],[data-test],[data-cy],[data-qa]";

  function clean(text: string | null | undefined, max: number): string {
    return (text || "").replace(/\s+/g, " ").trim().slice(0, max);
  }
  function esc(v: string): string {
    return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }
  function unique(sel: string): boolean {
    try {
      return document.querySelectorAll(sel).length === 1;
    } catch (e) {
      return false;
    }
  }
  // ids gerados automaticamente (React useId, bibliotecas de UI, contadores)
  // mudam a cada carregamento — usar eles deixa o teste quebrando do nada.
  function stableId(id: string): boolean {
    if (!id || id.length > 40) return false;
    if (/^[:\d]/.test(id)) return false;
    if (/\d{4,}/.test(id)) return false;
    if (/^(radix|headlessui|react-select|mui-|rc-|ember|:r)/i.test(id)) return false;
    return true;
  }

  function cssPath(el: Element): string {
    const parts: string[] = [];
    let node: Element | null = el;
    while (node && node.nodeType === 1 && parts.length < 4) {
      const tag = node.tagName.toLowerCase();
      let part = tag;
      const parent: Element | null = node.parentElement;
      if (parent) {
        let same = 0;
        let index = 0;
        for (let i = 0; i < parent.children.length; i++) {
          if (parent.children[i].tagName === node.tagName) {
            same++;
            if (parent.children[i] === node) index = same;
          }
        }
        if (same > 1) part += ":nth-of-type(" + index + ")";
      }
      parts.unshift(part);
      const candidate = parts.join(" > ");
      if (unique(candidate)) return candidate;
      node = parent;
    }
    return parts.join(" > ");
  }

  function roleOf(el: Element): string | null {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName;
    if (tag === "BUTTON") return "button";
    if (tag === "A" && el.getAttribute("href") !== null) return "link";
    if (tag === "INPUT") {
      const t = (el.getAttribute("type") || "").toLowerCase();
      if (t === "button" || t === "submit" || t === "reset") return "button";
    }
    return null;
  }

  function buildSelector(el: Element): { selector: string; fragile: boolean } {
    for (let i = 0; i < TEST_ATTRS.length; i++) {
      const v = el.getAttribute(TEST_ATTRS[i]);
      if (v) return { selector: "[" + TEST_ATTRS[i] + '="' + esc(v) + '"]', fragile: false };
    }
    const tag = el.tagName.toLowerCase();
    if (el.id && stableId(el.id)) {
      const sel = '[id="' + esc(el.id) + '"]';
      if (unique(sel)) return { selector: sel, fragile: false };
    }
    const name = el.getAttribute("name");
    if (name) {
      const sel = tag + '[name="' + esc(name) + '"]';
      if (unique(sel)) return { selector: sel, fragile: false };
    }
    const aria = el.getAttribute("aria-label");
    if (aria) {
      const sel = '[aria-label="' + esc(aria) + '"]';
      if (unique(sel)) return { selector: sel, fragile: false };
    }
    const placeholder = el.getAttribute("placeholder");
    if (placeholder) {
      const sel = tag + '[placeholder="' + esc(placeholder) + '"]';
      if (unique(sel)) return { selector: sel, fragile: false };
    }
    const role = roleOf(el);
    const text = clean(el.textContent || el.getAttribute("value") || el.getAttribute("title"), 50);
    if (role && text) {
      return { selector: "role=" + role + '[name="' + esc(text) + '"]', fragile: false };
    }
    if (text && text.length <= 40) {
      return { selector: 'text="' + esc(text) + '"', fragile: true };
    }
    return { selector: cssPath(el), fragile: true };
  }

  function labelOf(el: Element): string {
    const input = el as HTMLInputElement;
    let fromLabel = "";
    if (input.labels && input.labels.length > 0) fromLabel = clean(input.labels[0].textContent, 60);
    return (
      fromLabel ||
      clean(el.getAttribute("placeholder"), 60) ||
      clean(el.getAttribute("aria-label"), 60) ||
      clean(el.getAttribute("name"), 60) ||
      clean(el.textContent, 60) ||
      clean(el.getAttribute("title"), 60) ||
      clean(el.getAttribute("value"), 60)
    );
  }

  function record(action: any): void {
    try {
      w.__qaRecordAction(action);
    } catch (e) {
      /* a página pode estar sendo descarregada — ignora */
    }
  }

  // último valor já gravado por campo — evita passos duplicados
  const lastValue = new WeakMap<Element, string>();

  function recordFill(el: HTMLInputElement | HTMLTextAreaElement): void {
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "file" || type === "button" || type === "submit") return;
    if (lastValue.get(el) === el.value) return;
    lastValue.set(el, el.value);
    const built = buildSelector(el);
    record({
      type: "fill",
      selector: built.selector,
      fragile: built.fragile,
      label: labelOf(el),
      value: el.value,
      secret: type === "password",
    });
  }

  document.addEventListener(
    "click",
    function (e) {
      const raw = e.target as Element | null;
      if (!raw || !(raw as Element).closest) return;
      const el = (raw.closest(INTERACTIVE) as Element | null) || raw;
      const tag = el.tagName;
      const type = (el.getAttribute("type") || "").toLowerCase();

      // Campos de digitação e listas: o passo útil é o preenchimento/seleção
      // (registrado no evento "change"), não o clique que só deu foco.
      if (tag === "TEXTAREA" || tag === "SELECT") return;
      if (tag === "INPUT" && type !== "button" && type !== "submit" && type !== "reset" && type !== "image") return;
      // Clique em <label> de checkbox/radio dispara o "change" do próprio campo.
      if (tag === "LABEL" && (el as HTMLLabelElement).control) return;

      const built = buildSelector(el);
      record({ type: "click", selector: built.selector, fragile: built.fragile, label: labelOf(el) });
    },
    true
  );

  document.addEventListener(
    "change",
    function (e) {
      const el = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
      if (!el || !el.tagName) return;
      const tag = el.tagName;
      if (tag === "SELECT") {
        const select = el as HTMLSelectElement;
        if (lastValue.get(el) === select.value) return;
        lastValue.set(el, select.value);
        const built = buildSelector(el);
        const option = select.options[select.selectedIndex];
        record({
          type: "select",
          selector: built.selector,
          fragile: built.fragile,
          label: labelOf(el),
          value: select.value,
          optionLabel: option ? clean(option.textContent, 60) : "",
        });
        return;
      }
      if (tag !== "INPUT" && tag !== "TEXTAREA") return;
      const input = el as HTMLInputElement;
      const type = (input.getAttribute("type") || "").toLowerCase();
      if (type === "checkbox" || type === "radio") {
        const built = buildSelector(el);
        record({
          type: "check",
          selector: built.selector,
          fragile: built.fragile,
          label: labelOf(el),
          value: String(input.checked),
        });
        return;
      }
      recordFill(input);
    },
    true
  );

  // Enter dentro de um campo normalmente envia o formulário. Grava o valor
  // pendente ANTES (senão o "Enter" entraria no teste antes do preenchimento).
  document.addEventListener(
    "keydown",
    function (e) {
      const ke = e as KeyboardEvent;
      if (ke.key !== "Enter") return;
      const el = e.target as HTMLInputElement | null;
      if (!el || el.tagName !== "INPUT") return;
      const type = (el.getAttribute("type") || "").toLowerCase();
      if (type === "button" || type === "submit" || type === "checkbox" || type === "radio") return;
      recordFill(el);
      const built = buildSelector(el);
      record({ type: "press", selector: built.selector, fragile: built.fragile, label: labelOf(el), value: "Enter" });
    },
    true
  );
}
