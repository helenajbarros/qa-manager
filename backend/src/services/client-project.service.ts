import { prisma } from "../config/db";
import { detectFromZip, ProjectFit } from "./project-detect.service";

/** Projeto de testes do cliente já lido pelo robô (convenções), guardado por projeto (TestData kind="fit"). */
const KIND = "fit";

export async function loadFit(projectId: string): Promise<ProjectFit | null> {
  try {
    const row: any = await prisma.testData.findFirst({ where: { projectId, kind: KIND, name: "fit" } });
    return row?.data?.fit || null;
  } catch {
    return null; // sem projeto do cliente cadastrado, a exportação segue normal
  }
}

export async function saveFit(projectId: string, filename: string, fit: ProjectFit): Promise<void> {
  const data = { fit, filename: filename.slice(0, 120) } as any;
  const row: any = await prisma.testData.findFirst({ where: { projectId, kind: KIND, name: "fit" } });
  if (row) await prisma.testData.update({ where: { id: row.id }, data: { data } });
  else await prisma.testData.create({ data: { projectId, kind: KIND, name: "fit", data, source: "cliente" } });
}

export async function deleteFit(projectId: string): Promise<void> {
  await prisma.testData.deleteMany({ where: { projectId, kind: KIND } });
}

export async function learnClientProject(projectId: string, filename: string, zip: Buffer): Promise<ProjectFit> {
  const fit = await detectFromZip(zip);
  await saveFit(projectId, filename, fit);
  return fit;
}

export async function loadFitInfo(projectId: string): Promise<{ fit: ProjectFit; filename: string } | null> {
  try {
    const row: any = await prisma.testData.findFirst({ where: { projectId, kind: KIND, name: "fit" } });
    return row?.data?.fit ? { fit: row.data.fit, filename: String(row.data.filename || "") } : null;
  } catch {
    return null;
  }
}
