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
  metaAppId: string;
  metaEsConfigId: string;
  dataEncryptionKey: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3001),
    databaseUrl: process.env.DATABASE_URL ?? "",
    internalKey: process.env.DESK_INTERNAL_KEY || "dev-internal",
    demoPassword: process.env.DEMO_PASSWORD || "demo",
    sessionSecret: process.env.SESSION_SECRET || "dev-session-secret",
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
    metaAppId: process.env.META_APP_ID ?? "",
    metaEsConfigId: process.env.META_ES_CONFIG_ID ?? "",
    dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY ?? "",
  };
}

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return value;
}
