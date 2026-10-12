import { BILLING_INTERVALS, PAID_PLANS, type BillingInterval, type PaidPlan } from "@sabbaq/core";

export interface AppConfig {
  port: number;
  databaseUrl: string;
  internalKey: string;
  demoPassword: string;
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
  adminBootstrapEmail: string;
  adminBootstrapPassword: string;
  publicWebhookBaseUrl: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3001),
    databaseUrl: process.env.DATABASE_URL ?? "",
    internalKey: process.env.DESK_INTERNAL_KEY || "dev-internal",
    demoPassword: process.env.DEMO_PASSWORD || "demo",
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
    adminBootstrapEmail: process.env.ADMIN_BOOTSTRAP_EMAIL ?? "",
    adminBootstrapPassword: process.env.ADMIN_BOOTSTRAP_PASSWORD ?? "",
    publicWebhookBaseUrl: (process.env.PUBLIC_WEBHOOK_BASE_URL ?? "").replace(/\/$/, ""),
  };
}

/**
 * Graph host. Unset stays on graph.facebook.com.
 * A local mock may use http://127.0.0.1 or http://localhost. Anything else is ignored.
 */
export function graphApiBase(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.WHATSAPP_GRAPH_BASE ?? "").trim().replace(/\/$/, "");
  if (!raw) return "https://graph.facebook.com";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "https://graph.facebook.com";
  }
  const local = url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
  const facebook = url.protocol === "https:" && (url.hostname === "graph.facebook.com" || url.hostname.endsWith(".facebook.com"));
  if (!local && !facebook) return "https://graph.facebook.com";
  return url.origin;
}

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return value;
}

export interface PaddleConfig {
  /** `BILLING_CHECKOUT_ENABLED=true`. Off until the seller account and legal pages are approved. */
  checkoutEnabled: boolean;
  environment: "sandbox" | "production";
  apiBase: string;
  apiKey: string;
  clientToken: string;
  webhookSecret: string;
  prices: Record<PaidPlan, Record<BillingInterval, string>>;
  overagePrice: string;
}

/** Price ids come from env only. Sandbox and live ids are different strings; neither is committed. */
export function paddleConfig(env: NodeJS.ProcessEnv = process.env): PaddleConfig {
  const environment = (env.PADDLE_ENV ?? "").trim().toLowerCase() === "production" ? "production" : "sandbox";
  const read = (name: string) => (env[name] ?? "").trim();
  return {
    checkoutEnabled: read("BILLING_CHECKOUT_ENABLED") === "true",
    environment,
    apiBase: environment === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com",
    apiKey: read("PADDLE_API_KEY"),
    clientToken: read("PADDLE_CLIENT_TOKEN"),
    webhookSecret: read("PADDLE_WEBHOOK_SECRET"),
    prices: {
      starter: { month: read("PADDLE_PRICE_STARTER_MONTH"), year: read("PADDLE_PRICE_STARTER_YEAR") },
      growth: { month: read("PADDLE_PRICE_GROWTH_MONTH"), year: read("PADDLE_PRICE_GROWTH_YEAR") },
      scale: { month: read("PADDLE_PRICE_SCALE_MONTH"), year: read("PADDLE_PRICE_SCALE_YEAR") },
    },
    overagePrice: read("PADDLE_PRICE_OVERAGE"),
  };
}

/** Which plan and interval a Paddle price id belongs to, or null for an id we did not configure. */
export function planForPrice(priceId: string, config = paddleConfig()): { plan: PaidPlan; interval: BillingInterval } | null {
  if (!priceId) return null;
  for (const plan of PAID_PLANS) {
    for (const interval of BILLING_INTERVALS) {
      if (config.prices[plan][interval] === priceId) return { plan, interval };
    }
  }
  return null;
}

/** Unset, zero, or invalid disables the cap. */
function envPositive(name: string): number {
  const raw = process.env[name];
  if (!raw) return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}
