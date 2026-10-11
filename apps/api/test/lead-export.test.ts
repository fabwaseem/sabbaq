import { describe, expect, it } from "vitest";
import { leadExportBody, postLeadExport, signLeadExport } from "../src/modules/desk/lead-export";
import { fetchListingCsv } from "../src/modules/listings/listing-csv-url";
import { isBlockedAddress, recheckedAddress, type HostLookup } from "../src/modules/common/safe-url";

const publicLookup: HostLookup = async () => ["203.0.113.10"];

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
      eventId: "11111111-1111-1111-1111-111111111111",
      sentAt: "2026-10-08T00:00:00.000Z",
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
      lookup: publicLookup,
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
      lookup: publicLookup,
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

  it("reports an http failure as a category, without the status code", async () => {
    const result = await postLeadExport({
      url: "https://example.test/hook",
      secret: null,
      body: "{}",
      lookup: publicLookup,
      sleep: async () => undefined,
      fetchImpl: (async () => new Response("no", { status: 500 })) as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("http");
    expect(result.status).toBeNull();
    expect(JSON.stringify(result)).not.toContain("500");
  });

  it.each(["https://127.0.0.1/hook", "https://169.254.169.254/latest", "https://10.0.0.1/hook", "https://[::1]/hook"])(
    "blocks %s before any request",
    async (url) => {
      let called = false;
      const result = await postLeadExport({
        url,
        secret: null,
        body: "{}",
        lookup: async () => {
          called = true;
          return ["203.0.113.10"];
        },
        fetchImpl: (async () => {
          called = true;
          return new Response("no");
        }) as typeof fetch,
      });
      expect(result).toMatchObject({ ok: false, error: "blocked" });
      expect(called).toBe(false);
      expect(JSON.stringify(result)).not.toContain("127");
      expect(JSON.stringify(result)).not.toContain("169");
    },
  );

  it("blocks a hostname that resolves to a private or mapped address", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("no");
    }) as typeof fetch;
    const privateResult = await postLeadExport({
      url: "https://rebind.test/hook",
      secret: null,
      body: "{}",
      lookup: async () => ["10.1.2.3"],
      fetchImpl,
    });
    const mapped = await postLeadExport({
      url: "https://rebind.test/hook",
      secret: null,
      body: "{}",
      lookup: async () => ["::ffff:10.0.0.1"],
      fetchImpl,
    });
    expect(privateResult.error).toBe("blocked");
    expect(mapped.error).toBe("blocked");
    expect(called).toBe(false);
    expect(JSON.stringify(privateResult)).not.toContain("rebind");
  });

  it("blocks a redirect onto a private address and treats an Apps Script redirect as delivered", async () => {
    const calls: string[] = [];
    const redirected = await postLeadExport({
      url: "https://example.test/hook",
      secret: null,
      body: "{}",
      lookup: publicLookup,
      sleep: async () => undefined,
      fetchImpl: (async (url: string) => {
        calls.push(String(url));
        return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/secret" } });
      }) as typeof fetch,
    });
    expect(redirected.error).toBe("blocked");
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(redirected)).not.toContain("127.0.0.1");

    let scriptCalls = 0;
    const script = await postLeadExport({
      url: "https://script.google.com/macros/s/abc/exec",
      secret: null,
      body: "{}",
      lookup: publicLookup,
      fetchImpl: (async () => {
        scriptCalls += 1;
        return new Response(null, { status: 302, headers: { location: "https://script.googleusercontent.com/macros/echo" } });
      }) as typeof fetch,
    });
    expect(script.ok).toBe(true);
    expect(scriptCalls).toBe(1);
  });
});

describe("listing CSV URL", () => {
  it("rejects http and hides the URL when the fetch fails", async () => {
    await expect(fetchListingCsv("http://example.test/sheet.csv", fetch, publicLookup)).rejects.toThrow("Listing CSV URL must be https");
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => {
          throw new Error("getaddrinfo https://example.test/sheet.csv");
        }) as typeof fetch,
        publicLookup,
      ),
    ).rejects.toThrow("Listing CSV fetch failed");
  });

  it("returns a small CSV and refuses an oversized body", async () => {
    const csv = "ref,title\nA,Flat\n";
    const text = await fetchListingCsv(
      "https://example.test/sheet.csv",
      (async () => new Response(csv, { status: 200 })) as typeof fetch,
      publicLookup,
    );
    expect(text).toBe(csv);
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => new Response("x".repeat(1_000_001), { status: 200 })) as typeof fetch,
        publicLookup,
      ),
    ).rejects.toThrow("Listing CSV URL is larger than 1 MB");
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => new Response("x", { status: 200, headers: { "content-length": "1000001" } })) as typeof fetch,
        publicLookup,
      ),
    ).rejects.toThrow("Listing CSV URL is larger than 1 MB");
    await expect(
      fetchListingCsv(
        "https://example.test/sheet.csv",
        (async () => new Response("no", { status: 404 })) as typeof fetch,
        publicLookup,
      ),
    ).rejects.toThrow("Listing CSV URL returned HTTP 404");
  });

  it("follows a Google publish redirect and blocks private targets", async () => {
    const csv = "ref,title\nA,Flat\n";
    const text = await fetchListingCsv(
      "https://docs.google.com/spreadsheets/d/abc/pub?output=csv",
      (async (url: string) => {
        if (String(url).includes("docs.google.com")) {
          return new Response(null, {
            status: 302,
            headers: { location: "https://doc-0s.googleusercontent.com/export?format=csv" },
          });
        }
        return new Response(csv, { status: 200 });
      }) as typeof fetch,
      publicLookup,
    );
    expect(text).toBe(csv);

    const blocked = ["https://127.0.0.1/sheet.csv", "https://169.254.169.254/latest", "https://10.0.0.1/sheet.csv", "https://[::1]/sheet.csv"];
    for (const url of blocked) {
      await expect(fetchListingCsv(url, fetch, publicLookup)).rejects.toThrow("Listing CSV URL is not allowed");
    }
    await expect(fetchListingCsv("https://rebind.test/sheet.csv", fetch, async () => ["192.168.1.1"])).rejects.toThrow(
      "Listing CSV URL is not allowed",
    );
    let followed = 0;
    await expect(
      fetchListingCsv(
        "https://docs.google.com/spreadsheets/d/abc/pub?output=csv",
        (async () => {
          followed += 1;
          return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest" } });
        }) as typeof fetch,
        publicLookup,
      ),
    ).rejects.toThrow("Listing CSV URL is not allowed");
    expect(followed).toBe(1);
  });
});

describe("blocked relay and benchmark addresses", () => {
  it.each([
    "64:ff9b::1",
    "64:ff9b::ffff:ffff",
    "64:ff9b::192.0.2.1",
    "2002::1",
    "2002:abcd::1",
    "198.18.0.1",
    "198.19.255.1",
    "::ffff:198.18.0.1",
    "::ffff:c612:1",
    "64:ff9b:1::1",
    "64:ff9b:1:ffff::1",
    "fec0::1",
    "fef0::1",
    "2001:0:1::1",
    "2001:0000:4136:e378:8000:63bf:3fff:fdd2",
    "::c0a8:1",
    "::7f00:1",
    "::cb00:710a",
    "::192.168.0.1",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(["203.0.113.10", "198.17.0.1", "198.20.0.1", "223.255.255.255", "2001:4860:4860::8888", "2001:1::1", "64:ff9b:2::1", "fe00::1"])(
    "allows %s",
    (address) => {
      expect(isBlockedAddress(address)).toBe(false);
    },
  );

  it("rejects an export whose hostname resolves into those ranges", async () => {
    let called = false;
    for (const address of ["64:ff9b::1", "2002:abcd::1", "198.18.1.1"]) {
      const result = await postLeadExport({
        url: "https://example.test/hook",
        secret: null,
        body: "{}",
        lookup: async () => [address],
        fetchImpl: (async () => {
          called = true;
          return new Response("no");
        }) as typeof fetch,
      });
      expect(result.error).toBe("blocked");
    }
    expect(called).toBe(false);
  });
});

describe("multicast, reserved, and send-time DNS", () => {
  it.each([
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
    "::ffff:224.0.0.1",
    "::ffff:255.255.255.255",
    "ff00::1",
    "ff02::1",
    "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    "::",
    "::1",
    "fe80::1",
    "fe80::abcd:1",
    "fc00::1",
    "fd12:3456:789a::1",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it("refuses a hostname that rebinds to a blocked address on the send-time lookup", async () => {
    let lookups = 0;
    let fetched = false;
    await expect(
      recheckedAddress("https://rebind.test/hook", async () => {
        lookups += 1;
        return lookups === 1 ? ["203.0.113.10"] : ["224.0.0.1"];
      }),
    ).rejects.toMatchObject({ code: "blocked" });
    lookups = 0;
    const result = await postLeadExport({
      url: "https://rebind.test/hook",
      secret: null,
      body: "{}",
      lookup: async () => {
        lookups += 1;
        return lookups === 1 ? ["203.0.113.10"] : ["ff02::1"];
      },
      fetchImpl: (async () => {
        fetched = true;
        return new Response("ok");
      }) as typeof fetch,
    });
    expect(result.error).toBe("blocked");
    expect(fetched).toBe(false);
  });

  it("pins the address from the second lookup when both answers are public", async () => {
    const checked = await recheckedAddress("https://example.test/hook", async () => {
      return ["203.0.113.10", "203.0.113.11"];
    });
    expect(checked.address).toBe("203.0.113.10");
    let lookups = 0;
    const checkedAgain = await recheckedAddress("https://example.test/hook", async () => {
      lookups += 1;
      return lookups === 1 ? ["203.0.113.10"] : ["198.51.100.20"];
    });
    expect(checkedAgain.address).toBe("198.51.100.20");
  });
});
