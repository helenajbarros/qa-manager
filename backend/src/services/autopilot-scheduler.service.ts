import crypto from "crypto";
import { prisma } from "../config/db";
import { startAutopilot } from "./autopilot.service";

/**
 * Agendador: a cada minuto confere quais projetos têm o Autopilot agendado e
 * dispara os que estão no horário. Roda dentro do backend (só dispara com ele ligado).
 * O horário usa o fuso do servidor (variável TZ; no Docker o padrão é America/Sao_Paulo).
 */

export interface ScheduleLike {
  enabled: boolean;
  frequency: string;
  hour: number;
  weekday: number;
  lastRunAt?: Date | null;
}

export function isDue(s: ScheduleLike, now: Date = new Date()): boolean {
  if (!s.enabled) return false;
  const last = s.lastRunAt ? s.lastRunAt.getTime() : 0;
  if (s.frequency === "hourly") return !last || now.getTime() - last >= 60 * 60 * 1000;

  if (s.frequency === "weekly" && now.getDay() !== s.weekday) return false;
  const target = new Date(now);
  target.setHours(s.hour, 0, 0, 0);
  return now.getTime() >= target.getTime() && (!last || last < target.getTime());
}

export const newWebhookToken = () => crypto.randomBytes(24).toString("hex");

export async function tick(now: Date = new Date()): Promise<number> {
  const schedules = await prisma.autopilotSchedule.findMany({ where: { enabled: true } });
  let started = 0;
  for (const s of schedules) {
    if (!isDue(s, now)) continue;
    // marca antes de iniciar: se a rodada falhar ao começar, não fica tentando a cada minuto
    await prisma.autopilotSchedule.update({ where: { id: s.id }, data: { lastRunAt: now } });
    try {
      await startAutopilot(s.projectId, { trigger: "agendado" });
      started++;
    } catch (err: any) {
      console.warn(`[autopilot] agendamento do projeto ${s.projectId} não iniciou: ${err?.message}`);
    }
  }
  return started;
}

let timer: NodeJS.Timeout | undefined;
export function startScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    tick().catch((err) => console.warn("[autopilot] erro no agendador:", err?.message));
  }, 60 * 1000);
  timer.unref?.();
}
