const MAX_BYTES = 1_000_000;

/** Fetch a publish-to-web CSV. https only, no redirects, capped size and time. */
export async function fetchListingCsv(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error("Listing CSV URL must be https");
  }
  if (target.protocol !== "https:") throw new Error("Listing CSV URL must be https");
  let response: Response;
  try {
    response = await fetchImpl(target.toString(), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    if (/https?:\/\//i.test(raw)) throw new Error("Listing CSV fetch failed");
    throw new Error("Listing CSV fetch failed");
  }
  if (!response.ok) throw new Error(`Listing CSV URL returned HTTP ${response.status}`);
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) throw new Error("Listing CSV URL is larger than 1 MB");
  return text;
}
