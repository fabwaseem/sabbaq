import { paddleConfig } from "../common/config";
import { geminiUsable } from "../llm/llm-gate";
import { r2ConfigFromEnv } from "../common/object-store";

export type CheckState = "up" | "down" | "skipped";

export interface HealthChecks {
  api: CheckState;
  dashboard: CheckState;
  site: CheckState;
  database: CheckState;
  pgboss: CheckState;
  r2: CheckState;
  resend: CheckState;
  turnstile: CheckState;
  paddle: CheckState;
  meta: CheckState;
  openai: CheckState;
  gemini: CheckState;
}

export async function buildHealth(input: {
  site: Promise<CheckState> | CheckState;
  database: Promise<CheckState> | CheckState;
  dashboard?: Promise<CheckState> | CheckState;
  pgboss?: CheckState;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Promise<{ checks: HealthChecks; notes: { resend?: string } }> {
  const env = input.env ?? {};
  const timeoutMs = input.timeoutMs ?? 2000;
  const [site, database, dashboard] = await Promise.all([
    settle(input.site, timeoutMs),
    settle(input.database, timeoutMs),
    settle(input.dashboard ?? "skipped", timeoutMs),
  ]);
  const turnstile = Boolean((env.TURNSTILE_SECRET_KEY ?? "").trim() && ((env.TURNSTILE_SITE_KEY || env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) ?? "").trim());
  const paddle = paddleConfig(env);
  const checks: HealthChecks = {
    api: "up",
    dashboard,
    site,
    database,
    pgboss: input.pgboss ?? "skipped",
    r2: r2ConfigFromEnv(env) ? "up" : "skipped",
    resend: "skipped",
    turnstile: turnstile ? "up" : "down",
    paddle: paddle.apiKey && paddle.webhookSecret ? "up" : "down",
    meta: (env.META_APP_ID ?? "").trim() ? "up" : "down",
    openai: (env.OPENAI_API_KEY ?? "").trim() ? "up" : "down",
    gemini: geminiUsable(env) ? "up" : "down",
  };
  return { checks, notes: (env.RESEND_API_KEY ?? "").trim() ? { resend: "key set" } : {} };
}

export function versionCard(env: NodeJS.ProcessEnv = process.env): { sha: string | null; ref: string | null; label: string } {
  const sha = env.GIT_SHA?.trim() || null;
  const ref = env.GIT_REF?.trim() || null;
  return { sha, ref, label: sha ?? "SHA not set" };
}

function settle(work: Promise<CheckState> | CheckState, timeoutMs: number): Promise<CheckState> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("down"), timeoutMs);
    Promise.resolve(work).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve("down");
      },
    );
  });
}
