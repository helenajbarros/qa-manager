import { prisma } from "../config/db";

/** Histórico do chat "Ensinar o robô", por projeto (TestData kind="chat"): pode ser editado e apagado. */
export interface ChatMessage {
  id: string;
  from: "eu" | "robo";
  text: string;
  at: string;
}

const MAX = 300;

export async function listChat(projectId: string): Promise<ChatMessage[]> {
  const rows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "chat" }, orderBy: { createdAt: "asc" } }).catch(() => []);
  return rows.slice(-MAX).map((r) => ({ id: r.id, from: r.data?.from === "eu" ? "eu" : "robo", text: String(r.data?.text || ""), at: r.data?.at || r.createdAt }));
}

export async function addChat(projectId: string, from: "eu" | "robo", text: string): Promise<ChatMessage> {
  const at = new Date().toISOString();
  const row: any = await prisma.testData.create({
    data: { projectId, kind: "chat", name: `chat:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, data: { from, text: text.slice(0, 4000), at }, source: "chat" },
  });
  return { id: row.id, from, text, at };
}

export async function editChat(projectId: string, id: string, text: string): Promise<boolean> {
  const rows: any[] = await prisma.testData.findMany({ where: { projectId, kind: "chat" } });
  const row = rows.find((r) => r.id === id);
  if (!row || !text.trim()) return false;
  await prisma.testData.update({ where: { id }, data: { data: { ...row.data, text: text.slice(0, 4000), editedAt: new Date().toISOString() } } });
  return true;
}

export async function deleteChat(projectId: string, id: string): Promise<void> {
  await prisma.testData.deleteMany({ where: { id, projectId, kind: "chat" } });
}

export async function clearChat(projectId: string): Promise<void> {
  await prisma.testData.deleteMany({ where: { projectId, kind: "chat" } });
}
