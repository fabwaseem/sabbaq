import { Agent } from "undici";
import { cancelBody, defaultLookup, pinnedAgent, recheckedAddress, SafeUrlError, type HostLookup } from "../common/safe-url";

const MAX_BYTES = 1_000_000;

export type ListingFetchCode = "url_https" | "url_blocked" | "url_fetch_failed" | "url_http_status" | "url_too_large";

export class ListingFetchError extends Error {
  constructor(
    readonly code: ListingFetchCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Fetch a publish-to-web CSV.
 * docs.google.com redirects to *.googleusercontent.com, so up to three hops are followed.
 * Any other https host is allowed once its addresses pass the same private-IP checks.
 */
export async function fetchListingCsv(
  url: string,
  fetchImpl: typeof fetch = fetch,
  lookup: HostLookup = defaultLookup,
): Promise<string> {
  let current = url;
  for (let hop = 0; hop <= 3; hop += 1) {
    let checked: { url: URL; address: string };
    try {
      checked = await recheckedAddress(current, lookup);
    } catch (error) {
      if (error instanceof SafeUrlError && error.code === "https") throw new ListingFetchError("url_https", "Listing CSV URL must be https");
      if (error instanceof SafeUrlError && error.code === "network") throw fetchFailed();
      throw new ListingFetchError("url_blocked", "Listing CSV URL is not allowed");
    }
    const agent = pinnedAgent(checked.address);
    try {
      const response = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        dispatcher: agent,
      } as RequestInit & { dispatcher: Agent });
      if (isRedirect(response.status)) {
        const location = response.headers.get("location");
        await cancelBody(response);
        if (hop === 3 || !location) throw fetchFailed();
        current = new URL(location, current).toString();
        continue;
      }
      if (!response.ok) {
        await cancelBody(response);
        throw new ListingFetchError("url_http_status", `Listing CSV URL returned HTTP ${response.status}`);
      }
      return await readCapped(response);
    } catch (error) {
      if (error instanceof ListingFetchError) throw error;
      throw fetchFailed();
    } finally {
      await agent.close();
    }
  }
  throw fetchFailed();
}

function fetchFailed(): ListingFetchError {
  return new ListingFetchError("url_fetch_failed", "Listing CSV fetch failed");
}

function tooLarge(): ListingFetchError {
  return new ListingFetchError("url_too_large", "Listing CSV URL is larger than 1 MB");
}

async function readCapped(response: Response): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    await cancelBody(response);
    throw tooLarge();
  }
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text) > MAX_BYTES) throw tooLarge();
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    total += next.value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}
