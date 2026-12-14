import fs from "fs";
import path from "path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

/**
 * Agente Visual — compara o screenshot de uma execução contra a imagem
 * baseline do caso de teste, pixel a pixel, e gera uma imagem de "diff"
 * destacando (em vermelho) tudo que mudou, junto com o percentual de
 * pixels diferentes.
 */

const BASELINES_DIR = path.join(__dirname, "..", "..", "uploads", "baselines");
const DIFFS_DIR = path.join(__dirname, "..", "..", "uploads", "diffs");

// Acima disso, consideramos que houve uma regressão visual real (não só
// anti-aliasing/ruído de renderização).
export const VISUAL_REGRESSION_THRESHOLD_PERCENT = 1;

export function baselineFilePath(testCaseId: string) {
  return path.join(BASELINES_DIR, `${testCaseId}.png`);
}

export function hasBaseline(testCaseId: string): boolean {
  return fs.existsSync(baselineFilePath(testCaseId));
}

/**
 * Copia um screenshot já tirado para virar o novo baseline do caso de teste.
 */
export function saveBaseline(testCaseId: string, sourceScreenshotPath: string): string {
  fs.mkdirSync(BASELINES_DIR, { recursive: true });
  const dest = baselineFilePath(testCaseId);
  fs.copyFileSync(sourceScreenshotPath, dest);
  return `/uploads/baselines/${testCaseId}.png`;
}

export interface VisualDiffResult {
  diffPercent: number;
  diffUrl?: string;
  dimensionsChanged?: boolean;
}

/**
 * Compara o screenshot atual com o baseline salvo (se existir).
 * Retorna null se ainda não há baseline definido para esse caso de teste.
 */
export function compareWithBaseline(
  testCaseId: string,
  currentScreenshotPath: string
): VisualDiffResult | null {
  const baselinePath = baselineFilePath(testCaseId);
  if (!fs.existsSync(baselinePath)) return null;

  const baseline = PNG.sync.read(fs.readFileSync(baselinePath));
  const current = PNG.sync.read(fs.readFileSync(currentScreenshotPath));

  // Página mudou de tamanho (ex: novo elemento aumentou a altura) — já é
  // por si só uma diferença visual relevante, reportamos 100%.
  if (baseline.width !== current.width || baseline.height !== current.height) {
    return { diffPercent: 100, dimensionsChanged: true };
  }

  const { width, height } = baseline;
  const diff = new PNG({ width, height });

  const diffPixels = pixelmatch(baseline.data, current.data, diff.data, width, height, {
    threshold: 0.1,
    diffColor: [255, 0, 0],
  });

  const diffPercent = Math.round((diffPixels / (width * height)) * 10000) / 100;

  fs.mkdirSync(DIFFS_DIR, { recursive: true });
  const fileName = `${testCaseId}-${Date.now()}.png`;
  fs.writeFileSync(path.join(DIFFS_DIR, fileName), PNG.sync.write(diff));

  return { diffPercent, diffUrl: `/uploads/diffs/${fileName}` };
}
