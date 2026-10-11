import { randomUUID } from "crypto";
import { NotFoundException } from "@nestjs/common";
import { EMBEDDING_DIMS, searchText } from "@sabbaq/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KnowledgeIngest, PgVectorStore, type Embedder } from "../src/modules/knowledge/knowledge-ingest";
import { searchKnowledge } from "../src/modules/knowledge/knowledge-search";
import type { ObjectStore } from "../src/modules/common/object-store";
import { PrismaService } from "../src/modules/common/prisma.service";
import { withSystemScope, withWorkspace } from "../src/modules/workspace/workspace-scope";

const enabled = Boolean(process.env.DATABASE_URL && process.env.SABBAQ_SCOPE_INTEGRATION === "1");

describe.skipIf(!enabled)("knowledge ingest against postgres", () => {
  const stamp = randomUUID().slice(0, 8);
  const previous = process.env.PRODUCT_MODE;
  let prisma: PrismaService;
  let northId = "";
  let southId = "";

  beforeAll(async () => {
    process.env.PRODUCT_MODE = "1";
    prisma = new PrismaService();
    await prisma.$connect();
    const north = await withSystemScope(async () => await prisma.workspace.create({ data: workspaceData(`ingest-north-${stamp}`) }));
    const south = await withSystemScope(async () => await prisma.workspace.create({ data: workspaceData(`ingest-south-${stamp}`) }));
    northId = north.id;
    southId = south.id;
  });

  afterAll(async () => {
    if (prisma) {
      await withSystemScope(async () => {
        await prisma.workspace.deleteMany({ where: { id: { in: [northId, southId].filter(Boolean) } } });
      });
      await prisma.$disconnect();
    }
    if (previous === undefined) delete process.env.PRODUCT_MODE;
    else process.env.PRODUCT_MODE = previous;
  });

  it("ingests a note and a file inside the workspace transaction, and retrieval returns them", async () => {
    const store = memoryStore();
    const ingest = new KnowledgeIngest(prisma, embedder, new PgVectorStore(prisma), () => new Date(), { store });
    const note = await ingest.createNote(northId, {
      title: "Office hours",
      text: "The marina office opens Sunday to Thursday.",
    });
    expect(await ingest.process(note.id, northId)).toMatchObject({ status: "ready", chunks: 1, embedded: 1 });
    const file = await ingest.createFile(northId, { buffer: pdf(["Parking is included with the north apartment."]), name: "parking.pdf" });
    expect(await ingest.process(file.id, northId)).toMatchObject({ status: "ready", chunks: 1, embedded: 1 });

    const rows = await prisma.$queryRaw<Array<{ id: string; text: string; embedded: boolean }>>`
      SELECT c.id, c.text, c.embedding IS NOT NULL AS embedded
      FROM "KnowledgeChunk" c
      WHERE c."workspaceId" = ${northId}`;
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.embedded)).toBe(true);

    const hours = await withWorkspace(northId, async () => await searchKnowledge(prisma, queryEmbedder, northId, "When does the marina office open?"));
    expect(hours.vectorError).toBeNull();
    expect(hours.hits.some((hit) => hit.text.includes("marina office"))).toBe(true);
    const parking = await withWorkspace(northId, async () => await searchKnowledge(prisma, queryEmbedder, northId, "Is parking included with the apartment?"));
    expect(parking.hits.some((hit) => hit.text.includes("Parking is included"))).toBe(true);

    const southHours = await withWorkspace(southId, async () => await searchKnowledge(prisma, queryEmbedder, southId, "When does the marina office open?"));
    expect(southHours.hits.map((hit) => hit.chunkId)).not.toEqual(expect.arrayContaining(rows.map((row) => row.id)));
    expect(southHours.hits.some((hit) => rows.some((row) => row.id === hit.chunkId))).toBe(false);

    const document = await withSystemScope(
      async () => await prisma.knowledgeDocument.findFirst({ where: { workspaceId: northId }, select: { id: true } }),
    );
    await expect(
      withWorkspace(southId, async () =>
        prisma.$transaction(async (tx) => {
          await tx.knowledgeChunk.create({
            data: {
              documentId: document!.id,
              workspaceId: southId,
              ordinal: 0,
              text: "stolen",
              textNorm: "stolen",
              contentHash: `stolen-${stamp}`,
              tokenCount: 1,
            },
          });
        }),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("sees a document created in the same transaction as its chunk", async () => {
    await withWorkspace(northId, async () => {
      await prisma.$transaction(async (tx) => {
        const source = await tx.knowledgeSource.create({
          data: { workspaceId: northId, kind: "note", title: "Same transaction", status: "ready" },
        });
        const document = await tx.knowledgeDocument.create({
          data: {
            sourceId: source.id,
            workspaceId: northId,
            title: "Same transaction",
            language: "en",
            text: "Created with its chunk.",
            contentHash: `same-tx-${stamp}`,
            embeddingModel: "text-embedding-3-large",
            embeddingDims: 1024,
          },
        });
        await tx.knowledgeChunk.create({
          data: {
            documentId: document.id,
            workspaceId: northId,
            ordinal: 0,
            text: "Created with its chunk.",
            textNorm: "created with its chunk",
            contentHash: `same-tx-chunk-${stamp}`,
            tokenCount: 4,
          },
        });
      });
    });
    const chunk = await withSystemScope(
      async () => await prisma.knowledgeChunk.findFirst({ where: { workspaceId: northId, contentHash: `same-tx-chunk-${stamp}` } }),
    );
    expect(chunk?.text).toBe("Created with its chunk.");
  });
});

function bagVector(text: string): number[] {
  const vector = Array.from({ length: EMBEDDING_DIMS }, () => 0);
  for (const term of searchText(text).split(/[^\p{L}\p{N}]+/u)) {
    if (term.length < 2) continue;
    let hash = 0;
    for (let index = 0; index < term.length; index += 1) hash = (hash * 33 + term.charCodeAt(index)) >>> 0;
    vector[hash % EMBEDDING_DIMS] += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

const embedder: Embedder = {
  embed: async (texts) => ({ vectors: texts.map(bagVector), inputTokens: texts.length }),
};

const queryEmbedder = {
  embedQuery: async (text: string) => ({ vector: bagVector(text), inputTokens: 1 }),
};

function memoryStore(): ObjectStore {
  const objects = new Map<string, Buffer>();
  return {
    put: async (key, body) => {
      objects.set(key, Buffer.from(body));
    },
    get: async (key) => {
      const body = objects.get(key);
      if (!body) throw new Error("missing object");
      return body;
    },
    delete: async (key) => {
      objects.delete(key);
    },
  };
}

/** One Helvetica line. Enough for the file ingest to extract text. */
function pdf(pages: string[]): Buffer {
  const objects: string[] = [];
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((text, index) => {
    const pageId = pageIds[index]!;
    const escaped = text.replace(/[\\()]/g, (char) => `\\${char}`);
    const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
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

function workspaceData(slug: string) {
  return {
    slug,
    name: slug,
    brandName: slug,
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: {
      sun: null,
      mon: { open: "09:00", close: "18:00" },
      tue: { open: "09:00", close: "18:00" },
      wed: { open: "09:00", close: "18:00" },
      thu: { open: "09:00", close: "18:00" },
      fri: null,
      sat: null,
    },
    slotRules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 1, maxOffered: 1, fixedDemoSlots: false },
    managerName: "Hana",
    managerPhone: "+971500000099",
    areas: [],
    shadowMode: true,
    fixedDemoSlots: false,
    simulatorEnabled: false,
  };
}
