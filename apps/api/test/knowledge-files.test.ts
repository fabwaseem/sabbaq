import { BadRequestException, ConflictException, HttpException, ServiceUnavailableException } from "@nestjs/common";
import { crc32 } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_FILE_PAGES, detectFileType, extractFile, fileTitle, paymentPlanLines } from "../src/modules/knowledge/knowledge-files";
import { KEYWORD_SEARCH_SQL, VECTOR_SEARCH_SQL } from "../src/modules/knowledge/knowledge-search";
import type { ScannedReader } from "../src/modules/knowledge/knowledge-ingest";
import { ObjectStoreError, R2ObjectStore, knowledgeObjectKey, r2ConfigFromEnv, type ObjectStore } from "../src/modules/common/object-store";
import { memory, rejection } from "./knowledge-memory";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

/** A small but valid PDF: one Helvetica text line per page, or no text at all for a "scanned" page. */
function pdf(pages: Array<string | null>): Buffer {
  const objects: string[] = [];
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((text, index) => {
    const pageId = pageIds[index]!;
    const escaped = (text ?? "").replace(/[\\()]/g, (char) => `\\${char}`);
    const stream = text === null ? "0 0 m 10 10 l S" : `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(out, "latin1");
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A stored (uncompressed) zip with the parts mammoth needs to read a DOCX. */
function docx(paragraphs: string[]): Buffer {
  const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const files: Record<string, string> = {
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
      .map((text) => `<w:p><w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`)
      .join("")}</w:body></w:document>`,
  };
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, "utf8");
    const nameBytes = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

function memoryStore(): ObjectStore & { objects: Map<string, Buffer>; failPut: boolean; deleted: string[] } {
  const objects = new Map<string, Buffer>();
  const store = {
    objects,
    failPut: false,
    deleted: [] as string[],
    put: async (key: string, body: Buffer) => {
      if (store.failPut) throw new ObjectStoreError("storage_503", true);
      objects.set(key, Buffer.from(body));
    },
    get: async (key: string) => {
      const body = objects.get(key);
      if (!body) throw new ObjectStoreError("object_missing", false);
      return body;
    },
    delete: async (key: string) => {
      store.deleted.push(key);
      objects.delete(key);
    },
  };
  return store;
}

function code(error: unknown): unknown {
  return (error as HttpException).getResponse();
}

const BROCHURE = [
  "Marina Heights is a 40 storey tower in Dubai Marina with a gym and pool.",
  "Payment plan: 20% down payment, 40% during construction, 40% on handover.",
  "Service charge is collected yearly by the owners association.",
];

describe("knowledge file extraction", () => {
  it("detects the type from the bytes, not the name", () => {
    expect(detectFileType(pdf(["Hello world"]))).toBe("pdf");
    expect(detectFileType(docx(["Hello"]))).toBe("docx");
    expect(detectFileType(Buffer.from("PK\u0003\u0004 not a word file", "latin1"))).toBeNull();
    expect(detectFileType(Buffer.from("<html>%PDF-</html>"))).toBeNull();
    expect(fileTitle("C:\\fakepath\\Marina_Heights brochure.PDF")).toBe("Marina Heights brochure");
    expect(fileTitle("")).toBe("Document");
  });

  it("reads per-page text from a PDF, flags a PDF without a text layer as scanned, and reads a DOCX", async () => {
    const read = await extractFile(pdf(BROCHURE), "pdf");
    expect(read).toMatchObject({ type: "pdf", pages: 3, scanned: false });
    expect(read.pageTexts[1]).toContain("40% during construction");
    expect(await extractFile(pdf([null, null]), "pdf")).toMatchObject({ pages: 2, scanned: true });
    const word = await extractFile(docx(["Fees", "DLD fee is 4% of the price."]), "docx");
    expect(word).toMatchObject({ type: "docx", pages: 1, scanned: false });
    expect(word.pageTexts[0]).toContain("DLD fee is 4% of the price.");
    await expect(extractFile(Buffer.from("%PDF-1.4\ngarbage"), "pdf")).rejects.toMatchObject({ code: "unreadable_file" });
  });

  it("only lines with a plan term and a figure count as payment-plan lines", () => {
    expect(paymentPlanLines(BROCHURE.join("\n"))).toEqual(["Payment plan: 20% down payment, 40% during construction, 40% on handover."]);
    expect(paymentPlanLines("60/40 payment plan\nWe offer a flexible payment plan\nالدفعة الأولى 10%")).toEqual(["60/40 payment plan", "الدفعة الأولى 10%"]);
    expect(paymentPlanLines("10/11/26, 5:31 AM\nbrochure.kb.html 1/1\n60/40 payment plan")).toEqual(["60/40 payment plan"]);
    expect(paymentPlanLines("10/11/2026, 5:31 PM\npage.html 12/40")).toEqual([]);
  });
});

describe("knowledge file uploads", () => {
  it("rejects a file that is not a PDF or DOCX, an empty body, and uploads when storage is not configured", async () => {
    const store = memoryStore();
    const { ingest } = memory({ store });
    const html = await rejection(() => ingest.createFile("ws-1", { buffer: Buffer.from("<html></html>"), name: "page.pdf" }));
    expect(html).toBeInstanceOf(BadRequestException);
    expect(code(html)).toMatchObject({ code: "unsupported_file" });
    expect(code(await rejection(() => ingest.createFile("ws-1", { buffer: {}, name: "x.pdf" })))).toMatchObject({ code: "file_required" });
    const big = await rejection(() => ingest.createFile("ws-1", { buffer: Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(20 * 1024 * 1024)]) }));
    expect((big as HttpException).getStatus()).toBe(413);
    const { ingest: off } = memory();
    expect(off.uploadsEnabled).toBe(false);
    const unavailable = await rejection(() => off.createFile("ws-1", { buffer: pdf(["Hello world text"]) }));
    expect(unavailable).toBeInstanceOf(ServiceUnavailableException);
    expect(code(unavailable)).toMatchObject({ code: "uploads_unavailable" });
    expect(store.objects.size).toBe(0);
  });

  it("enforces the 100 page cap for everyone and the trial's 20 file pages", async () => {
    const store = memoryStore();
    const { ingest } = memory({ store });
    const long = pdf(Array.from({ length: MAX_FILE_PAGES + 1 }, (_, index) => `Page ${index} of the brochure text`));
    expect(code(await rejection(() => ingest.createFile("ws-1", { buffer: long })))).toMatchObject({ code: "too_many_pages", limit: 100 });

    process.env.PRODUCT_MODE = "1";
    const fifteen = (label: string) => pdf(Array.from({ length: 15 }, (_, index) => `${label} page ${index} has enough words to read`));
    expect(await ingest.createFile("ws-1", { buffer: fifteen("First"), name: "first.pdf" })).toMatchObject({ kind: "file", status: "queued" });
    const capped = await rejection(() => ingest.createFile("ws-1", { buffer: fifteen("Second"), name: "second.pdf" }));
    expect((capped as HttpException).getStatus()).toBe(402);
    expect(code(capped)).toMatchObject({ code: "plan_limit", field: "filePages", limit: 20 });
    expect(store.objects.size).toBe(1);
  });

  it("a scanned PDF without a vision reader fails fast with no_text_found and stores nothing", async () => {
    const store = memoryStore();
    const { db, ingest } = memory({ store });
    const scanned = await rejection(() => ingest.createFile("ws-1", { buffer: pdf([null, null, null]), name: "scan.pdf" }));
    expect(scanned).toBeInstanceOf(BadRequestException);
    expect(code(scanned)).toMatchObject({ code: "no_text_found" });
    expect(db.sources).toEqual([]);
    expect(store.objects.size).toBe(0);
  });

  it("a scanned PDF with a reader is read by the vision model, costed, and capped at 10 pages", async () => {
    const store = memoryStore();
    const reads: string[] = [];
    const scanned: ScannedReader = {
      readScannedPdf: async (_buffer, filename) => {
        reads.push(filename);
        return { text: "Floor plans\n\nEvery unit has a balcony.", inputTokens: 900, outputTokens: 40, usd: 0.01, model: "gpt-test" };
      },
    };
    const { db, ingest } = memory({ store, scanned });
    expect(code(await rejection(() => ingest.createFile("ws-1", { buffer: pdf(Array(11).fill(null)) })))).toMatchObject({ code: "too_many_scanned_pages", limit: 10 });
    const source = await ingest.createFile("ws-1", { buffer: pdf([null, null]), name: "scan.pdf" });
    expect(source.file).toMatchObject({ pages: 2, scanned: true });
    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready", chunks: 1 });
    expect(reads).toEqual(["scan.pdf"]);
    expect(db.chunks[0]?.text).toContain("Every unit has a balcony.");
    expect(db.costs).toContainEqual(expect.objectContaining({ workspaceId: "ws-1", kind: "llm", detail: "knowledge:vision", inputTokens: 900, model: "gpt-test" }));
  });

  it("a text PDF becomes chunks; payment-plan chunks stay unconfirmed until the owner confirms them", async () => {
    const store = memoryStore();
    const { db, ingest, calls } = memory({ store });
    const queued: string[] = [];
    ingest.attach(async (sourceId) => {
      queued.push(sourceId);
    });
    const source = await ingest.createFile("ws-1", { buffer: pdf(BROCHURE), name: "Marina_Heights.pdf" });
    expect(source).toMatchObject({ kind: "file", status: "queued", title: "Marina Heights", file: { name: "Marina_Heights.pdf", pages: 3, scanned: false } });
    expect(queued).toEqual([source.id]);
    expect([...store.objects.keys()]).toEqual([knowledgeObjectKey("ws-1", source.id)]);

    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready" });
    expect(db.chunks.map((chunk) => chunk.text).join("\n")).toContain("Marina Heights is a 40 storey tower");
    const planChunks = db.chunks.filter((chunk) => String(chunk.text).includes("during construction"));
    expect(planChunks.length).toBeGreaterThan(0);
    expect(planChunks.every((chunk) => (chunk.meta as { unconfirmed?: boolean }).unconfirmed === true)).toBe(true);
    const [listed] = await ingest.list("ws-1");
    expect(listed?.paymentPlan).toEqual({ lines: [BROCHURE[1]], confirmed: false });

    expect(await ingest.process(source.id, "ws-1")).toEqual({ status: "skipped", reason: "unchanged" });
    const embedCalls = calls.length;

    expect(await ingest.confirmPaymentPlan("ws-1", source.id)).toMatchObject({ status: "queued", paymentPlan: { confirmed: true } });
    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready" });
    expect(db.chunks.some((chunk) => (chunk.meta as { unconfirmed?: boolean }).unconfirmed)).toBe(false);
    expect(calls.length).toBe(embedCalls);
    expect((await ingest.list("ws-1"))[0]?.paymentPlan).toEqual({ lines: [BROCHURE[1]], confirmed: true });
  });

  it("search never returns unconfirmed chunks", () => {
    for (const sql of [VECTOR_SEARCH_SQL, KEYWORD_SEARCH_SQL.en, KEYWORD_SEARCH_SQL.ar]) {
      expect(sql).toContain(`COALESCE(c.meta->>'unconfirmed', 'false') <> 'true'`);
    }
  });

  it("a DOCX upload is indexed, a duplicate is refused with 409, and removal deletes the stored file", async () => {
    const store = memoryStore();
    const { db, ingest } = memory({ store });
    const bytes = docx(["Fees", "DLD fee is 4% of the price.", "Agency fee is 2%."]);
    const source = await ingest.createFile("ws-1", { buffer: bytes, name: "fees.docx" });
    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready" });
    expect(db.chunks.map((chunk) => chunk.text).join("\n")).toContain("Agency fee is 2%.");

    const duplicate = await rejection(() => ingest.createFile("ws-1", { buffer: bytes, name: "fees copy.docx" }));
    expect(duplicate).toBeInstanceOf(ConflictException);
    expect(code(duplicate)).toMatchObject({ code: "duplicate_file" });
    expect(await ingest.createFile("ws-2", { buffer: bytes, name: "fees.docx" })).toMatchObject({ status: "queued" });

    expect(await ingest.remove("ws-1", source.id)).toEqual({ ok: true });
    expect(store.deleted).toEqual([knowledgeObjectKey("ws-1", source.id)]);
    expect(db.sources.map((row) => row.workspaceId)).toEqual(["ws-2"]);
  });

  it("a failed store write removes the source and answers 503 upload_failed; a missing object fails the job for good", async () => {
    const store = memoryStore();
    const { db, ingest } = memory({ store });
    store.failPut = true;
    const failed = await rejection(() => ingest.createFile("ws-1", { buffer: pdf(BROCHURE) }));
    expect(failed).toBeInstanceOf(ServiceUnavailableException);
    expect(code(failed)).toMatchObject({ code: "upload_failed" });
    expect(db.sources).toEqual([]);

    store.failPut = false;
    const source = await ingest.createFile("ws-1", { buffer: pdf(BROCHURE) });
    store.objects.clear();
    expect(await ingest.process(source.id, "ws-1")).toEqual({ status: "error", code: "object_missing", retryInSeconds: null });
  });
});

describe("R2 object store", () => {
  const config = { accountId: "a".repeat(32), accessKeyId: "AKID", secretAccessKey: "secret", bucket: "sabbaq-knowledge" };

  it("signs requests to the account endpoint and maps responses to store errors", async () => {
    const seen: Request[] = [];
    let status = 200;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const request = input as Request;
      seen.push(request);
      return new Response(status === 200 ? "body" : null, { status });
    }) as typeof fetch;
    const store = new R2ObjectStore(config, fetchImpl);
    await store.put("knowledge/ws-1/src-1", Buffer.from("pdf"), "application/pdf");
    expect(seen[0]?.method).toBe("PUT");
    expect(seen[0]?.url).toBe(`https://${config.accountId}.r2.cloudflarestorage.com/sabbaq-knowledge/knowledge/ws-1/src-1`);
    expect(seen[0]?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/auto\/s3\/aws4_request/);
    expect((await store.get("knowledge/ws-1/src-1")).toString()).toBe("body");

    status = 404;
    await expect(store.get("knowledge/ws-1/src-1")).rejects.toMatchObject({ code: "object_missing", retryable: false });
    await expect(store.delete("knowledge/ws-1/src-1")).resolves.toBeUndefined();
    status = 503;
    await expect(store.put("knowledge/ws-1/src-1", Buffer.from("x"), "application/pdf")).rejects.toMatchObject({ code: "storage_503", retryable: true });
    status = 403;
    await expect(store.get("knowledge/ws-1/src-1")).rejects.toMatchObject({ code: "storage_denied", retryable: false });
    await expect(store.get("backups/db.dump")).rejects.toMatchObject({ code: "invalid_key" });
  });

  it("an unreachable endpoint is retryable, and keys and config are validated", async () => {
    const store = new R2ObjectStore(config, (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch);
    await expect(store.get("knowledge/ws-1/src-1")).rejects.toMatchObject({ code: "storage_unreachable", retryable: true });
    expect(() => knowledgeObjectKey("ws/../other", "src-1")).toThrow(ObjectStoreError);
    expect(r2ConfigFromEnv({ R2_ACCOUNT_ID: config.accountId, R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "bucket" })).toMatchObject({ bucket: "bucket" });
    expect(r2ConfigFromEnv({ R2_ACCOUNT_ID: "nope", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "bucket" })).toBeNull();
    expect(r2ConfigFromEnv({})).toBeNull();
  });
});

describe("R2 jurisdiction and endpoint", () => {
  const accountId = "b".repeat(32);
  const creds = {
    R2_ACCOUNT_ID: accountId,
    R2_ACCESS_KEY_ID: "AKID",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET: "sabbaq-knowledge",
  };
  const objectUrl = (host: string) => `${host}/sabbaq-knowledge/knowledge/ws-1/src-1`;

  async function putUrl(env: NodeJS.ProcessEnv): Promise<string> {
    const config = r2ConfigFromEnv(env);
    expect(config).not.toBeNull();
    const seen: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      seen.push(input instanceof Request ? input.url : String(input));
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    await new R2ObjectStore(config!, fetchImpl).put("knowledge/ws-1/src-1", Buffer.from("pdf"), "application/pdf");
    return seen[0] ?? "";
  }

  it("uses the default R2 host when jurisdiction is unset or default", async () => {
    const host = `https://${accountId}.r2.cloudflarestorage.com`;
    expect(await putUrl(creds)).toBe(objectUrl(host));
    expect(await putUrl({ ...creds, R2_JURISDICTION: "default" })).toBe(objectUrl(host));
    expect(await putUrl({ ...creds, R2_JURISDICTION: "  " })).toBe(objectUrl(host));
  });

  it("uses the EU jurisdiction host when R2_JURISDICTION is eu", async () => {
    expect(await putUrl({ ...creds, R2_JURISDICTION: "eu" })).toBe(objectUrl(`https://${accountId}.eu.r2.cloudflarestorage.com`));
  });

  it("uses the FedRAMP jurisdiction host when R2_JURISDICTION is fedramp", async () => {
    expect(await putUrl({ ...creds, R2_JURISDICTION: "fedramp" })).toBe(objectUrl(`https://${accountId}.fedramp.r2.cloudflarestorage.com`));
  });

  it("uses R2_ENDPOINT as the host even when a jurisdiction is set", async () => {
    expect(await putUrl({ ...creds, R2_JURISDICTION: "eu", R2_ENDPOINT: "https://storage.example.test/" })).toBe(objectUrl("https://storage.example.test"));
  });

  it("rejects an unknown R2_JURISDICTION when config is loaded", () => {
    const message = 'Unknown R2_JURISDICTION "apac". Expected unset, default, eu, or fedramp.';
    expect(() => r2ConfigFromEnv({ ...creds, R2_JURISDICTION: "apac" })).toThrow(message);
    expect(() => r2ConfigFromEnv({ R2_JURISDICTION: "apac" })).toThrow(message);
  });
});
