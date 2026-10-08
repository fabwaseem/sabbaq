import { createHmac } from "crypto";
import type { LeadExportPayload } from "@awwal/core";

export const LEAD_EXPORT_HEADER = "x-awwal-signature";

export function signLeadExport(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function leadExportBody(payload: LeadExportPayload): string {
  return JSON.stringify(payload);
}

/**
 * POST the JSON body. The signature is the HMAC-SHA256 of that body.
 * Three attempts, with a short backoff. Errors stay free of the URL.
 */
export async function postLeadExport(input: {
  url: string;
  secret: string | null;
  body: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ ok: boolean; attempts: number; status: number | null; error: string | null }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let target: URL;
  try {
    target = new URL(input.url);
  } catch {
    return { ok: false, attempts: 0, status: null, error: "url must be https" };
  }
  if (target.protocol !== "https:") return { ok: false, attempts: 0, status: null, error: "url must be https" };
  const signature = input.secret ? signLeadExport(input.body, input.secret) : null;
  if (signature) target.searchParams.set("sig", signature);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature) headers[LEAD_EXPORT_HEADER] = `sha256=${signature}`;
  const waits = [0, 250, 1000];
  let lastStatus: number | null = null;
  let lastError: string | null = null;
  for (let attempt = 1; attempt <= waits.length; attempt += 1) {
    const wait = waits[attempt - 1] ?? 0;
    if (wait) await sleep(wait);
    try {
      const response = await fetchImpl(target.toString(), {
        method: "POST",
        headers,
        body: input.body,
        signal: AbortSignal.timeout(8_000),
      });
      lastStatus = response.status;
      if (response.ok) return { ok: true, attempts: attempt, status: response.status, error: null };
      lastError = `HTTP ${response.status}`;
    } catch {
      lastStatus = null;
      lastError = "network";
    }
  }
  return { ok: false, attempts: waits.length, status: lastStatus, error: lastError };
}
