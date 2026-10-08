import { describe, expect, it } from "vitest";
import { leadExportBody, postLeadExport, signLeadExport } from "../src/lead-export";
import { fetchListingCsv } from "../src/listing-csv-url";

describe("lead export delivery", () => {
  it("rejects a non-https URL before any request", async () => {
    const result = await postLeadExport({ url: "http://example.test/hook", secret: null, body: "{}" });
    expect(result).toEqual({ ok: false, attempts: 0, status: null, error: "url must be https" });
  });

  it("retries a failing endpoint and signs the body", async () => {
    const sleeps: number[] = [];
    const statuses = [500, 500, 200];
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const body = leadExportBody({
      event: "qualified",
      phone: "+971500000001",
      name: "Lina",
      language: "en",
      intent: "buy",
      area: "JVC",
      bedrooms: 2,
      budgetMinAed: null,
      budgetMaxAed: 1500000,
      timeline: null,
      financing: null,
      purpose: null,
      agent: null,
      status: "handed_off",
      viewingTime: null,
      listingRefs: [],
      conversationLink: "/leads/conv-1",
      createdAt: "2026-10-08T00:00:00.000Z",
      updatedAt: "2026-10-08T00:00:00.000Z",
    });
    const result = await postLeadExport({
      url: "https://example.test/hook",
      secret: "shared-secret",
      body,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: (async (url: string, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string>;
        calls.push({ url: String(url), headers, body: String(init?.body) });
        return new Response("no", { status: statuses[calls.length - 1] });
      }) as typeof fetch,
    });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(3);
    expect(sleeps).toEqual([250, 1000]);
    const signature = signLeadExport(body, "shared-secret");
    expect(calls[0]?.headers["x-awwal-signature"]).toBe(`sha256=${signature}`);
    expect(new URL(calls[0]?.url ?? "").searchParams.get("sig")).toBe(signature);
    expect(calls[2]?.url).toContain("sig=");
  });

  it("reports a network failure without the URL", async () => {
    const result = await postLeadExport({
      url: "https://example.test/hook",
      secret: null,
      body: "{}",
      sleep: async () => undefined,
      fetchImpl: (async () => {
        throw new Error("connect https://example.test/hook refused");
      }) as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(3);
    expect(result.error).toBe("network");
    expect(JSON.stringify(result)).not.toContain("https://");
  });
});

describe("listing CSV URL", () => {
  it("rejects http and hides the URL when the fetch fails", async () => {
    await expect(fetchListingCsv("http://example.test/sheet.csv")).rejects.toThrow("Listing CSV URL must be https");
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => {
          throw new Error("getaddrinfo https://example.test/sheet.csv");
        }) as typeof fetch,
      ),
    ).rejects.toThrow("Listing CSV fetch failed");
  });

  it("returns a small CSV and refuses an oversized body", async () => {
    const csv = "ref,title\nA,Flat\n";
    const text = await fetchListingCsv(
      "https://example.test/sheet.csv",
      (async () => new Response(csv, { status: 200 })) as typeof fetch,
    );
    expect(text).toBe(csv);
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => new Response("x".repeat(1_000_001), { status: 200 })) as typeof fetch,
      ),
    ).rejects.toThrow("Listing CSV URL is larger than 1 MB");
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => new Response("no", { status: 404 })) as typeof fetch,
      ),
    ).rejects.toThrow("Listing CSV URL returned HTTP 404");
  });
});
