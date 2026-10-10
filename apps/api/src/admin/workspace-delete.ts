import { crc32 } from "zlib";

const DAY_MS = 24 * 60 * 60 * 1000;
export const DELETE_HOLD_MS = 14 * DAY_MS;

export function confirmSlug(slug: string, typed: string) {
  if (slug.trim() !== typed.trim()) return { ok: false as const, error: "slug" };
  return { ok: true as const, data: { deletedAt: new Date(), shadowForced: true } };
}

export function noteBody(body: string) {
  const text = body.trim();
  if (!text) return { ok: false as const, error: "body" };
  if (text.length > 2000) return { ok: false as const, error: "too_long" };
  return { ok: true as const, body: text };
}

export function tagValue(tag: string) {
  const value = tag.trim().toLowerCase();
  if (!value || value.length > 32 || !/^[a-z0-9-]+$/.test(value)) return { ok: false as const, error: "tag" };
  return { ok: true as const, tag: value };
}

export function zipFile(name: string, body: Buffer): Buffer {
  const nameBuf = Buffer.from(name);
  const crc = crc32(body);
  const local = Buffer.concat([
    u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
    u32(crc), u32(body.length), u32(body.length), u16(nameBuf.length), u16(0),
    nameBuf, body,
  ]);
  const central = Buffer.concat([
    u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
    u32(crc), u32(body.length), u32(body.length), u16(nameBuf.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(0),
    nameBuf,
  ]);
  const end = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(1), u16(1), u32(central.length), u32(local.length), u16(0),
  ]);
  return Buffer.concat([local, central, end]);
}

export function workspaceExportZip(workspace: { slug: string; accessTokenEnc?: string }) {
  const safe = { slug: workspace.slug };
  return zipFile("workspace.json", Buffer.from(JSON.stringify(safe)));
}

export async function anonymiseExpiredDeletes(
  db: {
    workspace: {
      findMany: (args: { where: { deletedAt: { lte: Date } } }) => Promise<Array<{ id: string; deletedAt: Date | null }>>;
      findUnique: (args: { where: { id: string } }) => Promise<{ deletedAt: Date | null } | null>;
    };
    conversation: { updateMany: (args: { where: { workspaceId: string }; data: { leadName: null; leadPhone: string } }) => Promise<unknown> };
  },
  now = new Date(),
) {
  const cutoff = new Date(now.getTime() - DELETE_HOLD_MS);
  const due = await db.workspace.findMany({ where: { deletedAt: { lte: cutoff } } });
  const changed: string[] = [];
  for (const row of due) {
    const fresh = await db.workspace.findUnique({ where: { id: row.id } });
    if (!fresh?.deletedAt || fresh.deletedAt.getTime() > cutoff.getTime()) continue;
    await db.conversation.updateMany({ where: { workspaceId: row.id }, data: { leadName: null, leadPhone: "deleted" } });
    changed.push(row.id);
  }
  return changed;
}

function u16(value: number) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value);
  return buf;
}

function u32(value: number) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0);
  return buf;
}
