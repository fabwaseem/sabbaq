import { csvLine } from "../listings/csv";

export interface LeadExportRecord {
  id: string;
  createdAt: Date;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  phone: string;
  name: string | null;
  language: string;
  status: string;
  channel: string;
  agentId: string | null;
  agentName: string | null;
  area: string | null;
  intent: string | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  bedrooms: number | null;
  isTest: boolean;
  source?: string | null;
  sourceReceivedAt?: Date | null;
}

export interface LeadExportQuery {
  from: Date | null;
  to: Date | null;
  status: string | null;
  /** Set when the caller asked for leads with no assigned agent. */
  unassignedOnly: boolean;
  /** Ignored when unassignedOnly is set. Null means every agent. */
  agentId: string | null;
}

/** Rows returned in one download. One extra row is read so a full cap can be told from a short one. */
export const LEAD_EXPORT_CAP = 50_000;

const HEADERS = [
  "id",
  "created_at",
  "first_inbound_at",
  "first_reply_at",
  "phone",
  "name",
  "language",
  "status",
  "channel",
  "agent_id",
  "agent",
  "area",
  "intent",
  "budget_min_aed",
  "budget_max_aed",
  "bedrooms",
  "is_test",
  "source",
  "source_received_at",
  "first_contact_ms",
];

export function selectLeadExport(rows: LeadExportRecord[], query: LeadExportQuery): LeadExportRecord[] {
  return rows.filter((row) => {
    if (query.status && row.status !== query.status) return false;
    if (query.unassignedOnly) {
      if (row.agentId) return false;
    } else if (query.agentId && row.agentId !== query.agentId) {
      return false;
    }
    const at = row.sourceReceivedAt ?? row.firstInboundAt ?? row.createdAt;
    if (query.from && at < query.from) return false;
    if (query.to && at > query.to) return false;
    return true;
  });
}

type DateBounds = { gte?: Date; lte?: Date };

/**
 * Prisma filter for one workspace export. Date uses first inbound, then created time.
 * `workspaceId` null is the legacy settings row, which has no workspace column filter.
 */
export function leadExportWhere(query: LeadExportQuery, workspaceId: string | null) {
  const where: {
    workspaceId?: string;
    systemThread: false;
    status?: string;
    assignedAgentId?: string | null;
    AND?: Array<{
      OR: [
        { firstInboundAt: DateBounds },
        { AND: [{ firstInboundAt: null }, { createdAt: DateBounds }] },
        { AND: [{ firstInboundAt: null }, { sourceReceivedAt: DateBounds }] },
      ];
    }>;
  } = {
    systemThread: false,
    ...(workspaceId ? { workspaceId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.unassignedOnly ? { assignedAgentId: null } : query.agentId ? { assignedAgentId: query.agentId } : {}),
  };
  if (!query.from && !query.to) return where;
  const inbound: DateBounds = {};
  const created: DateBounds = {};
  if (query.from) {
    inbound.gte = query.from;
    created.gte = query.from;
  }
  if (query.to) {
    inbound.lte = query.to;
    created.lte = query.to;
  }
  return {
    ...where,
    AND: [
      {
        OR: [
          { firstInboundAt: inbound },
          { AND: [{ firstInboundAt: null }, { createdAt: created }] },
          { AND: [{ firstInboundAt: null }, { sourceReceivedAt: inbound }] },
        ] as [
          { firstInboundAt: DateBounds },
          { AND: [{ firstInboundAt: null }, { createdAt: DateBounds }] },
          { AND: [{ firstInboundAt: null }, { sourceReceivedAt: DateBounds }] },
        ],
      },
    ],
  };
}

export function leadsCsv(rows: LeadExportRecord[]): string {
  const lines = [
    HEADERS,
    ...rows.map((row) => [
      row.id,
      iso(row.createdAt),
      row.firstInboundAt ? iso(row.firstInboundAt) : "",
      row.firstReplyAt ? iso(row.firstReplyAt) : "",
      row.phone,
      row.name ?? "",
      row.language,
      row.status,
      row.channel,
      row.agentId ?? "",
      row.agentName ?? "",
      row.area ?? "",
      row.intent ?? "",
      row.budgetMinAed == null ? "" : String(row.budgetMinAed),
      row.budgetMaxAed == null ? "" : String(row.budgetMaxAed),
      row.bedrooms == null ? "" : String(row.bedrooms),
      row.isTest ? "true" : "false",
      row.source ?? "",
      row.sourceReceivedAt ? iso(row.sourceReceivedAt) : "",
      firstContactMs(row),
    ]),
  ];
  return lines.map((line) => csvLine(line)).join("\n") + "\n";
}

function iso(date: Date): string {
  return date.toISOString();
}

function firstContactMs(row: LeadExportRecord): string {
  const started = row.sourceReceivedAt ?? row.firstInboundAt;
  if (!started || !row.firstReplyAt) return "";
  return String(Math.max(0, row.firstReplyAt.getTime() - started.getTime()));
}
