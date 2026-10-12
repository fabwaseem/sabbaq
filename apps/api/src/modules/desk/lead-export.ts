import { createHmac } from "crypto";
import type { LeadExportPayload } from "@sabbaq/core";
import { Agent } from "undici";
import { cancelBody, defaultLookup, pinnedAgent, recheckedAddress, SafeUrlError, type HostLookup } from "../common/safe-url";

export const LEAD_EXPORT_HEADER = "x-awwal-signature";

export function signLeadExport(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function leadExportBody(payload: LeadExportPayload): string {
  return JSON.stringify(payload);
}

/**
 * POST the JSON body. The signature is the HMAC-SHA256 of that body.
 * Three attempts, with a short backoff. The owner only sees a reason category.
 * A 302 or 303 from script.google.com means the Apps Script web app ran.
 */
export async function postLeadExport(input: {
  url: string;
  secret: string | null;
  body: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  lookup?: HostLookup;
}): Promise<{ ok: boolean; attempts: number; status: number | null; error: string | null }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const resolve = input.lookup ?? defaultLookup;
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)));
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
  let lastError: string | null = null;
  for (let attempt = 1; attempt <= waits.length; attempt += 1) {
    const wait = waits[attempt - 1] ?? 0;
    if (wait) await sleep(wait);
    const outcome = await deliverOnce(target.toString(), headers, input.body, fetchImpl, resolve);
    if (outcome.ok) return { ok: true, attempts: attempt, status: null, error: null };
    lastError = outcome.error;
    if (outcome.error === "blocked") return { ok: false, attempts: attempt, status: null, error: "blocked" };
  }
  return { ok: false, attempts: waits.length, status: null, error: lastError };
}

async function deliverOnce(
  start: string,
  headers: Record<string, string>,
  body: string,
  fetchImpl: typeof fetch,
  resolve: HostLookup,
): Promise<{ ok: boolean; error: string }> {
  let current = start;
  for (let hop = 0; hop <= 2; hop += 1) {
    let checked: { url: URL; address: string };
    try {
      checked = await recheckedAddress(current, resolve);
    } catch (error) {
      if (error instanceof SafeUrlError && error.code === "network") return { ok: false, error: "network" };
      return { ok: false, error: "blocked" };
    }
    const agent = pinnedAgent(checked.address);
    try {
      const response = await fetchImpl(current, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
        dispatcher: agent,
      } as RequestInit & { dispatcher: Agent });
      const location = response.headers.get("location");
      await cancelBody(response);
      if (response.ok) return { ok: true, error: "http" };
      if (checked.url.hostname === "script.google.com" && (response.status === 302 || response.status === 303)) {
        return { ok: true, error: "http" };
      }
      if (response.status === 301 || response.status === 302 || response.status === 303 || response.status === 307 || response.status === 308) {
        if (hop === 2 || !location) return { ok: false, error: "redirect" };
        current = new URL(location, current).toString();
        continue;
      }
      return { ok: false, error: "http" };
    } catch {
      return { ok: false, error: "network" };
    } finally {
      await agent.close();
    }
  }
  return { ok: false, error: "redirect" };
}
