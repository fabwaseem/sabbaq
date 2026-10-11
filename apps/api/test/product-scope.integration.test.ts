import { randomUUID } from "crypto";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { emptyState } from "@sabbaq/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { searchKnowledge } from "../src/modules/knowledge/knowledge-search";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";
import { withSystemScope, withWorkspace } from "../src/modules/workspace/workspace-scope";

const enabled = Boolean(process.env.DATABASE_URL && process.env.SABBAQ_SCOPE_INTEGRATION === "1");

describe.skipIf(!enabled)("product scope against postgres", () => {
  const stamp = randomUUID().slice(0, 8);
  const previous = {
    mode: process.env.PRODUCT_MODE,
    key: process.env.DATA_ENCRYPTION_KEY,
    app: process.env.META_APP_ID,
    es: process.env.META_ES_CONFIG_ID,
    secret: process.env.WHATSAPP_APP_SECRET,
    keyV2: process.env.ENCRYPTION_KEY_V2,
    saltV2: process.env.ENCRYPTION_SALT_V2,
  };
  let prisma: PrismaService;
  let northId = "";
  let southId = "";

  beforeAll(async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.DATA_ENCRYPTION_KEY = "integration-scope-key";
    process.env.META_APP_ID = "app";
    process.env.META_ES_CONFIG_ID = "es";
    process.env.WHATSAPP_APP_SECRET = "secret";
    process.env.ENCRYPTION_KEY_V2 = Buffer.alloc(32, 7).toString("base64");
    process.env.ENCRYPTION_SALT_V2 = Buffer.alloc(16, 9).toString("base64");
    prisma = new PrismaService();
    await prisma.$connect();
    const north = await withSystemScope(async () => await prisma.workspace.create({ data: workspaceData(`north-${stamp}`) }));
    const south = await withSystemScope(async () => await prisma.workspace.create({ data: workspaceData(`south-${stamp}`) }));
    northId = north.id;
    southId = south.id;
    const state = emptyState();
    state.status = "handed_off";
    await withSystemScope(async () => {
      await prisma.conversation.create({
        data: {
          workspaceId: southId,
          leadPhone: `+97150${stamp.replace(/-/g, "").slice(0, 7)}1`,
          channel: "simulator",
          state,
          status: "handed_off",
          handedOffAt: new Date(Date.now() - 30 * 60_000),
        },
      });
      await prisma.conversation.create({
        data: {
          workspaceId: northId,
          leadPhone: `+97150${stamp.replace(/-/g, "").slice(0, 7)}2`,
          channel: "simulator",
          state: emptyState(),
          status: "new",
        },
      });
    });
  });

  afterAll(async () => {
    if (prisma) {
      await withSystemScope(async () => {
        await prisma.workspace.deleteMany({ where: { id: { in: [northId, southId].filter(Boolean) } } });
      });
      await prisma.$disconnect();
    }
    restore("PRODUCT_MODE", previous.mode);
    restore("DATA_ENCRYPTION_KEY", previous.key);
    restore("META_APP_ID", previous.app);
    restore("META_ES_CONFIG_ID", previous.es);
    restore("WHATSAPP_APP_SECRET", previous.secret);
    restore("ENCRYPTION_KEY_V2", previous.keyV2);
    restore("ENCRYPTION_SALT_V2", previous.saltV2);
  });

  it("finds an overdue conversation in another workspace", async () => {
    const desk = new DeskService(
      prisma,
      {} as WhatsAppService,
      new GeminiService(),
      { refreshAllTokens: async () => [] } as unknown as OnboardingService,
    );
    const result = await desk.runSlaCheck();
    expect(result.alerts).toBe(1);
    const south = await withSystemScope(
      async () => await prisma.conversation.findFirst({ where: { workspaceId: southId, handedOffAt: { not: null } } }),
    );
    expect(south?.slaAlertedAt).toBeInstanceOf(Date);
  });

  it("sees WhatsApp connections across workspaces", async () => {
    const crypto = new CryptoService();
    const checked: string[] = [];
    await withSystemScope(async () => {
      await prisma.whatsAppConnection.create({
        data: connectionData(northId, `pn-${stamp}-n`, `waba-${stamp}-n`, crypto.encrypt("north-token")),
      });
      await prisma.whatsAppConnection.create({
        data: connectionData(southId, `pn-${stamp}-s`, `waba-${stamp}-s`, crypto.encrypt("south-token")),
      });
    });
    const onboarding = new OnboardingService(prisma, crypto, {
      debugToken: async (token: string) => {
        checked.push(token);
        return { isValid: true, expiresAt: new Date(Date.now() + 30 * 86400_000), scopes: "whatsapp_business_messaging" };
      },
    } as unknown as WhatsAppService);
    const alerts = await onboarding.refreshAllTokens({ oncePerDay: false });
    expect(alerts).toEqual([]);
    expect(checked.sort()).toEqual(["north-token", "south-token"]);
  });

  it("has pgvector, round-trips a 1024-dimension chunk, and refuses a chunk under another workspace's document", async () => {
    const extension = await prisma.$queryRaw<Array<{ extname: string }>>`SELECT extname FROM pg_extension WHERE extname = 'vector'`;
    expect(extension).toHaveLength(1);
    const document = await withWorkspace(northId, async () => {
      const source = await prisma.knowledgeSource.create({ data: { workspaceId: northId, kind: "note", title: "Fees" } });
      return await prisma.knowledgeDocument.create({
        data: {
          sourceId: source.id,
          workspaceId: northId,
          title: "Fees",
          language: "en",
          text: "Service charge is AED 18 per sq ft",
          contentHash: "doc-hash",
          embeddingModel: "text-embedding-3-large",
          embeddingDims: 1024,
        },
      });
    });
    const chunkData = {
      documentId: document.id,
      ordinal: 0,
      text: "Service charge is AED 18 per sq ft",
      textNorm: "service charge is aed 18 per sq ft",
      contentHash: "chunk-hash",
      tokenCount: 9,
    };
    const chunk = await withWorkspace(northId, async () => await prisma.knowledgeChunk.create({ data: { ...chunkData, workspaceId: northId } }));
    const vector = Array.from({ length: 1024 }, (_, index) => (index % 7) / 10);
    await prisma.$executeRaw`UPDATE "KnowledgeChunk" SET embedding = ${`[${vector.join(",")}]`}::vector WHERE id = ${chunk.id} AND "workspaceId" = ${northId}`;
    const [row] = await prisma.$queryRaw<Array<{ embedding: string; dims: number; en: string; ar: string }>>`
      SELECT embedding::text AS embedding, vector_dims(embedding) AS dims, "searchEn"::text AS en, "searchAr"::text AS ar
      FROM "KnowledgeChunk" WHERE id = ${chunk.id} AND "workspaceId" = ${northId}`;
    expect(row?.dims).toBe(1024);
    expect((JSON.parse(row?.embedding ?? "[]") as number[]).map((value) => Math.round(value * 10) / 10)).toEqual(vector);
    expect(row?.en).toContain("'charge'");
    expect(row?.ar).not.toBe("");

    await expect(
      withWorkspace(southId, async () => await prisma.knowledgeChunk.create({ data: { ...chunkData, workspaceId: northId } })),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(withWorkspace(southId, async () => await prisma.knowledgeChunk.create({ data: chunkData }))).rejects.toBeInstanceOf(NotFoundException);
    expect(await withSystemScope(async () => await prisma.knowledgeChunk.count({ where: { workspaceId: southId } }))).toBe(0);
  });

  it("search as workspace A never returns workspace B's chunk with the same text and vector", async () => {
    const vector = Array.from({ length: 1024 }, (_, index) => ((index % 5) + 1) / 10);
    const text = "Agency fee is two percent and the office opens Sunday to Thursday";
    const seed = async (workspaceId: string, label: string) =>
      await withWorkspace(workspaceId, async () => {
        const source = await prisma.knowledgeSource.create({ data: { workspaceId, kind: "note", title: `Office ${label}` } });
        const document = await prisma.knowledgeDocument.create({
          data: {
            sourceId: source.id,
            workspaceId,
            title: `Office ${label}`,
            language: "en",
            text,
            contentHash: `search-doc-${label}`,
            embeddingModel: "text-embedding-3-large",
            embeddingDims: 1024,
          },
        });
        const chunk = await prisma.knowledgeChunk.create({
          data: { documentId: document.id, workspaceId, ordinal: 0, text, textNorm: text.toLowerCase(), contentHash: `search-chunk-${label}`, tokenCount: 12, meta: { language: "en" } },
        });
        await prisma.$executeRaw`UPDATE "KnowledgeChunk" SET embedding = ${`[${vector.join(",")}]`}::vector WHERE id = ${chunk.id} AND "workspaceId" = ${workspaceId}`;
        return chunk.id;
      });
    const northChunk = await seed(northId, "north");
    const southChunk = await seed(southId, "south");
    const embedder = { embedQuery: async () => ({ vector, inputTokens: 3 }) };
    const found = await withWorkspace(northId, async () => await searchKnowledge(prisma, embedder, northId, "agency fee office"));
    const ids = found.hits.map((hit) => hit.chunkId);
    expect(found.vectorError).toBeNull();
    expect(ids).toContain(northChunk);
    expect(ids).not.toContain(southChunk);
    expect(found.hits.find((hit) => hit.chunkId === northChunk)).toMatchObject({ keyword: true, title: "Office north" });
    const injected = await withWorkspace(northId, async () => await searchKnowledge(prisma, embedder, northId, `x' OR "workspaceId" = '${southId}' --`));
    expect(injected.hits.map((hit) => hit.chunkId)).not.toContain(southChunk);
  });

  it("blocks a number that already belongs to another workspace", async () => {
    const onboarding = new OnboardingService(prisma, new CryptoService(), {} as WhatsAppService);
    await expect(
      onboarding.complete(
        { code: "signup-code", phoneNumberId: `pn-${stamp}-n`, wabaId: `waba-${stamp}-other` },
        southId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      onboarding.complete(
        { code: "signup-code", phoneNumberId: `pn-${stamp}-n`, wabaId: `waba-${stamp}-other` },
        southId,
      ),
    ).rejects.toThrow("already connected to another workspace");
  });
});

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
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

function connectionData(workspaceId: string, phoneNumberId: string, wabaId: string, accessTokenEnc: string) {
  return { workspaceId, phoneNumberId, wabaId, accessTokenEnc };
}
