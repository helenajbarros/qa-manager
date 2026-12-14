/**
 * Tipo de ambiente do projeto — escolhido por quem conhece o projeto, porque cada sistema usa nomes diferentes
 * (homolog, staging, hml, qa, preview…) e o endereço nem sempre diz.
 *  - "auto": o robô tenta reconhecer pelo endereço (padrão);
 *  - "teste": é homologação/staging/teste: pode criar dados;
 *  - "producao": nunca cria, edita nem apaga dados (só leitura).
 */
import { prisma } from "../config/db";
import { looksLikeTestEnv } from "./spec-host";

export type EnvKind = "auto" | "teste" | "producao";

export async function loadEnvKind(projectId: string): Promise<EnvKind> {
  const row = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: "scope", name: "environment" } } }).catch(() => null);
  const v = (row?.data as any)?.kind;
  return v === "teste" || v === "producao" ? v : "auto";
}

export async function saveEnvKind(projectId: string, kind: unknown): Promise<EnvKind> {
  const k: EnvKind = kind === "teste" || kind === "producao" ? kind : "auto";
  if (k === "auto") {
    await prisma.testData.deleteMany({ where: { projectId, kind: "scope", name: "environment" } });
    return k;
  }
  await prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "scope", name: "environment" } },
    create: { projectId, kind: "scope", name: "environment", data: { kind: k } as any, source: "manual" },
    update: { data: { kind: k } as any },
  });
  return k;
}

/**
 * O robô pode criar/editar/apagar dados nesta rodada?
 *  - produção: nunca;
 *  - teste: sim;
 *  - auto: rodada manual sim (a tela pede confirmação se o endereço não parecer de teste); automática só se o endereço parecer de teste.
 */
export function writesAllowed(kind: EnvKind, trigger: "manual" | "agendado" | "webhook" | undefined, url: string): boolean {
  if (kind === "producao") return false;
  if (kind === "teste") return true;
  return (trigger || "manual") === "manual" || looksLikeTestEnv(url);
}
