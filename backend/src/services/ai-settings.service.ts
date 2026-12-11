import fs from "fs";
import path from "path";
import { isAIEnabled } from "./ai-switch";
import { encryptSecret, revealSecret } from "../utils/secret";

/**
 * Chave da IA guardada pela tela Configurações (criptografada, no volume local; nunca vai no zip).
 * Valor do .env/ambiente tem prioridade: se ANTHROPIC_API_KEY já veio do ambiente, a tela só mostra isso.
 */
const DIR = path.join(__dirname, "..", "..", "uploads", ".private");
const FILE = path.join(DIR, "ai-settings.json");
const ENV_KEY_AT_START = process.env.ANTHROPIC_API_KEY || "";
const ENV_MODEL_AT_START = process.env.AI_MODEL || "";

interface Stored { apiKey?: string; model?: string }

function read(): Stored {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

export function looksLikeApiKey(k: string): boolean {
  return /^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(k.trim());
}

/** Aplica o que foi salvo na tela ao processo (só onde o ambiente não definiu nada). */
export function applyAISettings() {
  const s = read();
  const key = revealSecret(s.apiKey);
  if (!ENV_KEY_AT_START) {
    if (key) process.env.ANTHROPIC_API_KEY = key; else delete process.env.ANTHROPIC_API_KEY;
  }
  if (!ENV_MODEL_AT_START) {
    if (s.model) process.env.AI_MODEL = s.model; else delete process.env.AI_MODEL;
  }
}

export function saveAISettings(patch: { apiKey?: string; model?: string }) {
  const s = read();
  if (typeof patch.apiKey === "string" && patch.apiKey.trim()) s.apiKey = encryptSecret(patch.apiKey.trim());
  if (typeof patch.model === "string") s.model = patch.model.trim().replace(/[^A-Za-z0-9._:\-/]/g, "").slice(0, 80) || undefined;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s), { mode: 0o600 });
  applyAISettings();
}

export function clearAIKey() {
  const s = read();
  delete s.apiKey;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s), { mode: 0o600 });
  applyAISettings();
}

export function aiSettingsStatus() {
  const key = process.env.ANTHROPIC_API_KEY || "";
  return {
    configured: !!key,
    enabled: isAIEnabled(),
    source: ENV_KEY_AT_START ? "ambiente (.env)" : key ? "tela de configurações" : null,
    last4: key ? key.slice(-4) : null,
    model: process.env.AI_MODEL || "",
    defaultModel: "claude-sonnet-5-5",
    editable: !ENV_KEY_AT_START,
  };
}

/** Chamada mínima para conferir se a chave funciona (gasta uma fração de centavo). */
export async function testAIKey(): Promise<{ ok: boolean; message: string }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, message: "Nenhuma chave configurada." };
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: process.env.AI_MODEL || "claude-sonnet-5-5", max_tokens: 8, messages: [{ role: "user", content: "Responda apenas: ok" }] }),
    });
    if (r.ok) return { ok: true, message: "Funcionou: a chave e o modelo respondem." };
    if (r.status === 401) return { ok: false, message: "Chave recusada (inválida, apagada ou expirada). Crie outra no console." };
    if (r.status === 402 || r.status === 403) return { ok: false, message: "Sem permissão ou sem crédito. Confira o saldo em Billing." };
    if (r.status === 404) return { ok: false, message: "Modelo não encontrado. Confira o nome do modelo." };
    if (r.status === 429) return { ok: false, message: "Limite de uso atingido agora. Tente de novo em instantes." };
    return { ok: false, message: `A API respondeu com erro ${r.status}.` };
  } catch {
    return { ok: false, message: "Não consegui falar com a API (internet ou bloqueio de rede)." };
  }
}
