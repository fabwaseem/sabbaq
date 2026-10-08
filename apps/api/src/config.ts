import { resolveSessionSecret } from "@awwal/core";

export interface AppConfig {
  port: number;
  databaseUrl: string;
  internalKey: string;
  demoPassword: string;
  sessionSecret: string;
  whatsappToken: string;
  whatsappPhoneNumberId: string;
  whatsappVerifyToken: string;
  whatsappAppSecret: string;
  whatsappGraphVersion: string;
  geminiApiKey: string;
  geminiReplyModel: string;
  geminiReplyFallbackModel: string;
  geminiExtractModel: string;
  geminiTranscribeModel: string;
  geminiReplyTimeoutMs: number;
  geminiExtractTimeoutMs: number;
  llmProvider: string;
  openaiApiKey: string;
  openaiReplyModel: string;
  openaiExtractModel: string;
  openaiTranscribeModel: string;
  openaiReplyTimeoutMs: number;
  openaiExtractTimeoutMs: number;
  openaiDailyTokenCap: number;
  metaAppId: string;
  metaEsConfigId: string;
  dataEncryptionKey: string;
  superadminEmail: string;
  superadminPassword: string;
  publicWebhookBaseUrl: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3001),
    databaseUrl: process.env.DATABASE_URL ?? "",
    internalKey: process.env.DESK_INTERNAL_KEY || "dev-internal",
    demoPassword: process.env.DEMO_PASSWORD || "demo",
    sessionSecret: resolveSessionSecret(process.env),
    whatsappToken: process.env.WHATSAPP_TOKEN ?? "",
    whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? "",
    whatsappAppSecret: process.env.WHATSAPP_APP_SECRET ?? "",
    whatsappGraphVersion: process.env.WHATSAPP_GRAPH_VERSION || "v21.0",
    geminiApiKey: process.env.GEMINI_API_KEY ?? "",
    geminiReplyModel: process.env.GEMINI_REPLY_MODEL || "gemini-3.5-flash-lite",
    geminiReplyFallbackModel: process.env.GEMINI_REPLY_FALLBACK_MODEL ?? "",
    geminiExtractModel: process.env.GEMINI_EXTRACT_MODEL || "gemini-3.5-flash-lite",
    geminiTranscribeModel: process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-3.5-flash",
    geminiReplyTimeoutMs: envMs("GEMINI_REPLY_TIMEOUT_MS", 4_000),
    geminiExtractTimeoutMs: envMs("GEMINI_EXTRACT_TIMEOUT_MS", 3_000),
    llmProvider: process.env.LLM_PROVIDER?.trim().toLowerCase() ?? "",
    openaiApiKey: process.env.OPENAI_API_KEY ?? "",
    openaiReplyModel: process.env.OPENAI_REPLY_MODEL || "gpt-4.1-mini",
    openaiExtractModel: process.env.OPENAI_EXTRACT_MODEL || "gpt-4.1-mini",
    openaiTranscribeModel: process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe",
    openaiReplyTimeoutMs: envMs("OPENAI_REPLY_TIMEOUT_MS", 4_000),
    openaiExtractTimeoutMs: envMs("OPENAI_EXTRACT_TIMEOUT_MS", 3_000),
    openaiDailyTokenCap: envPositive("OPENAI_DAILY_TOKEN_CAP"),
    metaAppId: process.env.META_APP_ID ?? "",
    metaEsConfigId: process.env.META_ES_CONFIG_ID ?? "",
    dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY ?? "",
    superadminEmail: process.env.SUPERADMIN_EMAIL ?? "",
    superadminPassword: process.env.SUPERADMIN_PASSWORD ?? "",
    publicWebhookBaseUrl: (process.env.PUBLIC_WEBHOOK_BASE_URL ?? "").replace(/\/$/, ""),
  };
}

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return value;
}

/** Unset, zero, or invalid disables the cap. */
function envPositive(name: string): number {
  const raw = process.env[name];
  if (!raw) return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}
