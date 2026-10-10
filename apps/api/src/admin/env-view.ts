const ALLOWED = [
  "NODE_ENV",
  "APP_ORIGIN",
  "DATABASE_URL",
  "ADMIN_API_KEY",
  "RESEND_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "META_APP_ID",
  "META_ES_CONFIG_ID",
  "WHATSAPP_APP_SECRET",
  "PADDLE_API_KEY",
  "PADDLE_WEBHOOK_SECRET",
  "PADDLE_PRICE_STARTER_MONTH",
  "PADDLE_PRICE_STARTER_YEAR",
  "PADDLE_PRICE_GROWTH_MONTH",
  "PADDLE_PRICE_GROWTH_YEAR",
  "PADDLE_PRICE_SCALE_MONTH",
  "PADDLE_PRICE_SCALE_YEAR",
  "PADDLE_PRICE_OVERAGE",
  "R2_BUCKET",
  "R2_JURISDICTION",
  "GIT_SHA",
  "GIT_REF",
  "INDEXNOW_KEY",
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET_KEY",
] as const;

export function presentEnv(env: NodeJS.ProcessEnv, role: string): Array<{ name: string; value: string }> {
  return ALLOWED.map((name) => ({ name, value: presentValue(name, (env[name] ?? "").trim(), role) }));
}

function presentValue(name: string, raw: string, role: string): string {
  if (!raw) return "unset";
  if (name.startsWith("PADDLE_PRICE_")) return role === "owner" ? raw.slice(-4) : "set";
  if (name === "DATABASE_URL" || /KEY|SECRET|PASSWORD|TOKEN/i.test(name)) return "set";
  if (name === "APP_ORIGIN") {
    try {
      return new URL(raw).origin;
    } catch {
      return "set";
    }
  }
  if (name === "GIT_SHA" || name === "GIT_REF" || name === "NODE_ENV" || name === "R2_BUCKET" || name === "R2_JURISDICTION") return raw;
  return "set";
}
