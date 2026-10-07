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
  geminiExtractModel: string;
  geminiTranscribeModel: string;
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
    geminiReplyModel: process.env.GEMINI_REPLY_MODEL || "gemini-3.7-flash",
    geminiExtractModel: process.env.GEMINI_EXTRACT_MODEL || "gemini-3.5-flash-lite",
    geminiTranscribeModel: process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-3.5-flash",
    metaAppId: process.env.META_APP_ID ?? "",
    metaEsConfigId: process.env.META_ES_CONFIG_ID ?? "",
    dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY ?? "",
  };
}
