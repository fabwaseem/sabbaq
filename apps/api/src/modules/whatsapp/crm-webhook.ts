import { createHmac } from "crypto";
import { Agent } from "undici";
import { cancelBody, defaultLookup, pinnedAgent, recheckedAddress, SafeUrlError, type HostLookup } from "../common/safe-url";

export const CRM_WEBHOOK_QUEUE = "crm-webhook";
export const CRM_RETRY_LIMIT = 5;
export const CRM_RETRY_DELAY_SECONDS = 60;
export const CRM_EXPIRE_SECONDS = 300;
export const CRM_SIGNATURE_HEADER = "x-sabbaq-signature";

export function signCrmBody(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

/**
 * One POST. pg-boss owns retries. Redirects are not followed.
 * The error is a category, never the response body or the secret.
 */
export async function postCrmWebhook(input: {
  url: string;
  secret: string;
  body: string;
  fetchImpl?: typeof fetch;
  lookup?: HostLookup;
}): Promise<{ ok: boolean; status: number | null; error: string | null }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const resolve = input.lookup ?? defaultLookup;
  let target: URL;
  try {
    target = new URL(input.url);
  } catch {
    return { ok: false, status: null, error: "blocked" };
  }
  if (target.protocol !== "https:") return { ok: false, status: null, error: "blocked" };
  let checked: { url: URL; address: string };
  try {
    checked = await recheckedAddress(target.toString(), resolve);
  } catch (error) {
    if (error instanceof SafeUrlError && error.code === "network") return { ok: false, status: null, error: "network" };
    return { ok: false, status: null, error: "blocked" };
  }
  const agent = pinnedAgent(checked.address);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    [CRM_SIGNATURE_HEADER]: `sha256=${signCrmBody(input.body, input.secret)}`,
  };
  try {
    const response = await fetchImpl(target.toString(), {
      method: "POST",
      headers,
      body: input.body,
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
      dispatcher: agent,
    } as RequestInit & { dispatcher: Agent });
    await cancelBody(response);
    if (response.status >= 300 && response.status < 400) return { ok: false, status: response.status, error: "redirect" };
    if (!response.ok) return { ok: false, status: response.status, error: "http" };
    return { ok: true, status: response.status, error: null };
  } catch {
    return { ok: false, status: null, error: "network" };
  } finally {
    await agent.close();
  }
}
