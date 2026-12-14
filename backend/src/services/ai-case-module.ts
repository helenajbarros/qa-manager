import { inferModule } from "./autopilot-generator.service";

/**
 * Caso sugerido pela IA não é um módulo: ele entra no módulo real da tela/assunto (descoberto pelo texto,
 * entre os módulos que o projeto já tem) e fica marcado só pela tag "ia-sugerido".
 * Sem pista no texto, vai para "Geral". Nunca cria módulo "IA · …".
 */
export function moduleForAiCase(c: { title: string; steps?: unknown }, registered: string[]): string {
  const real = registered.filter((m) => m && !/^IA\s*·/i.test(m) && m !== "Geral");
  return inferModule(`${c.title} ${JSON.stringify(c.steps || "")}`, real) || "Geral";
}
