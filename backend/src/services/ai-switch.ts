import fs from "fs";
import path from "path";

/** Chave geral "IA ligada/desligada": desligar não apaga a chave, só faz o robô seguir apenas com as regras. */
const FILE = path.join(__dirname, "..", "..", "uploads", ".private", "ai-switch.json");
let cache: boolean | null = null;

export function isAIEnabled(): boolean {
  if (cache !== null) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(FILE, "utf8")).enabled !== false;
  } catch {
    cache = true;
  }
  return cache;
}
export function setAIEnabled(on: boolean) {
  cache = !!on;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ enabled: cache }), { mode: 0o600 });
  } catch { /* fica só em memória */ }
}
