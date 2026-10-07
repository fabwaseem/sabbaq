export interface LeadTiming {
  status: string;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  viewingBooked: boolean;
}

export interface DeskMetrics {
  leads: number;
  medianFirstReplyMs: number | null;
  noReplyPct: number;
  slowPct: number;
  answeredUnderFiveMinPct: number;
  viewingsBooked: number;
  byStatus: Record<string, number>;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function deskMetrics(leads: LeadTiming[]): DeskMetrics {
  const byStatus: Record<string, number> = {};
  const replyMs: number[] = [];
  let noReply = 0;
  let slow = 0;
  let underFive = 0;
  let withInbound = 0;
  let viewingsBooked = 0;
  for (const lead of leads) {
    byStatus[lead.status] = (byStatus[lead.status] ?? 0) + 1;
    if (lead.viewingBooked) viewingsBooked += 1;
    if (!lead.firstInboundAt) continue;
    withInbound += 1;
    if (!lead.firstReplyAt) {
      noReply += 1;
      slow += 1;
      continue;
    }
    const delta = lead.firstReplyAt.getTime() - lead.firstInboundAt.getTime();
    replyMs.push(delta);
    if (delta <= 5 * 60_000) underFive += 1;
    if (delta > 60 * 60_000) slow += 1;
  }
  const base = withInbound || 1;
  return {
    leads: leads.length,
    medianFirstReplyMs: median(replyMs),
    noReplyPct: withInbound ? (noReply / base) * 100 : 0,
    slowPct: withInbound ? (slow / base) * 100 : 0,
    answeredUnderFiveMinPct: withInbound ? (underFive / base) * 100 : 0,
    viewingsBooked,
    byStatus,
  };
}

/** leads × (no-reply share + slow share) × cost per lead. Shares are percents. */
export function leakageAed(
  leadsPerMonth: number,
  noReplyPct: number,
  slowPct: number,
  costPerLeadAed: number,
): number {
  return leadsPerMonth * ((noReplyPct + slowPct) / 100) * costPerLeadAed;
}
