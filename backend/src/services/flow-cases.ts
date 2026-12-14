import type { PageFinding } from "./exploratory.service";
import { relativePath } from "./autopilot-generator.service";

/**
 * Transforma o que o robô fez em "Preencher e avançar" em casos de teste legíveis (em português), no mesmo vocabulário
 * que o compilador entende. Assim o caminho de negócio descoberto vira um caso que você lê, edita e leva embora.
 */
export interface FlowCase {
  title: string;
  steps: { action: string; expected: string }[];
}

const SKIP_TYPES = new Set(["checkbox", "radio", "select", "select-one", "file", "hidden", "submit", "button", "image", "reset"]);

export function casesFromFlows(pages: PageFinding[], baseUrl: string): FlowCase[] {
  const out: FlowCase[] = [];
  for (const p of pages) {
    if (!p.flow?.length) continue;
    const path = relativePath(p.url, baseUrl).split("?")[0] || "/";
    const steps: FlowCase["steps"] = [{ action: `Acessar ${path}`, expected: "" }];
    let hasAssertion = false;
    for (const f of p.flow) {
      for (const field of f.fields) {
        if (!field.visible || SKIP_TYPES.has(field.type) || field.tag === "select") continue;
        const name = (field.label || field.placeholder || field.ariaLabel || field.name || "").replace(/\s+/g, " ").trim();
        if (name) steps.push({ action: `Preencher o campo ${name}`, expected: "" });
      }
      const label = f.advance.label.replace(/\s+/g, " ").trim();
      if (!label) continue;
      const dest = f.urlAfter ? relativePath(f.urlAfter, baseUrl).split("?")[0] : "";
      if (dest && dest !== path) {
        steps.push({ action: `Clicar em ${label}`, expected: `Abre a tela ${dest}` });
        hasAssertion = true;
      } else {
        steps.push({ action: `Clicar em ${label}`, expected: "Sem erros" });
        hasAssertion = true;
      }
    }
    if (steps.length >= 3 && hasAssertion) out.push({ title: `Fluxo: ${(p.title || path).slice(0, 60)} (${path})`, steps });
  }
  return out;
}
