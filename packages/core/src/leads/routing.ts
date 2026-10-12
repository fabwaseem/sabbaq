import { isWithinBusinessHours, type BusinessHours } from "../listings/slots";
import type { Language, RouteAgent } from "../shared/types";

export interface RouteDecision {
  agent: RouteAgent | null;
  nextCursor: number;
  reason: string;
}

export function pickAgent(input: {
  agents: RouteAgent[];
  area: string | null;
  language: Language;
  cursor: number;
  now?: Date;
  timeZone?: string;
  listingAgentId?: string | null;
}): RouteDecision {
  const active = input.agents
    .filter((agent) => agent.active)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (active.length === 0) {
    return { agent: null, nextCursor: input.cursor, reason: "no active agents" };
  }

  const pinned = input.listingAgentId ? active.find((agent) => agent.id === input.listingAgentId) : undefined;
  if (pinned) {
    return { agent: pinned, nextCursor: input.cursor, reason: `listing agent (${pinned.name})` };
  }

  const roster = active.filter((agent) => !agent.isFallback);
  const fallback = active.find((agent) => agent.isFallback);
  const areaAndLang = roster.filter(
    (agent) =>
      !!input.area &&
      agent.areas.includes(input.area) &&
      agent.languages.includes(input.language),
  );
  const areaOnly = roster.filter((agent) => !!input.area && agent.areas.includes(input.area));
  const langOnly = roster.filter((agent) => agent.languages.includes(input.language));
  const tiers = [
    areaAndLang.length ? { pool: areaAndLang, reason: `area + language (${input.area}, ${input.language})` } : null,
    areaOnly.length ? { pool: areaOnly, reason: `area (${input.area})` } : null,
    langOnly.length ? { pool: langOnly, reason: `language (${input.language})` } : null,
    roster.length ? { pool: roster, reason: "round-robin" } : null,
  ].filter((tier): tier is { pool: RouteAgent[]; reason: string } => Boolean(tier));

  for (const tier of tiers) {
    const open = tier.pool.filter((agent) => !constrained(agent, input.now, input.timeZone));
    if (open.length > 0) return choose(open, input.cursor, tier.reason);
  }

  if (fallback) {
    return { agent: fallback, nextCursor: input.cursor, reason: `fallback agent (${fallback.name})` };
  }

  const first = tiers.find((tier) => tier.pool.length > 0);
  if (first) return choose(first.pool, input.cursor, first.reason);
  return { agent: null, nextCursor: input.cursor, reason: "no active agents" };
}

/** The next active agent after a missed SLA. The current agent is not chosen again. */
export function reassignAgent(input: {
  agents: RouteAgent[];
  currentId: string | null;
  area: string | null;
  language: Language;
  cursor: number;
  now?: Date;
  timeZone?: string;
}): RouteDecision {
  const others = input.agents.filter((agent) => agent.active && agent.id !== input.currentId);
  if (others.length === 0) return { agent: null, nextCursor: input.cursor, reason: "no other agent" };
  const decision = pickAgent({
    agents: others,
    area: input.area,
    language: input.language,
    cursor: input.cursor,
    now: input.now,
    timeZone: input.timeZone,
    listingAgentId: null,
  });
  if (!decision.agent || decision.agent.id === input.currentId) {
    return { agent: null, nextCursor: input.cursor, reason: "no other agent" };
  }
  return { ...decision, reason: `sla reassignment (${decision.agent.name})` };
}

function choose(pool: RouteAgent[], cursor: number, reason: string): RouteDecision {
  const index = ((cursor % pool.length) + pool.length) % pool.length;
  return { agent: pool[index], nextCursor: cursor + 1, reason };
}

function constrained(agent: RouteAgent, now?: Date, timeZone?: string): boolean {
  if (agent.maxOpenLeads != null && (agent.openLeadCount ?? 0) >= agent.maxOpenLeads) return true;
  if (!agent.workingHours || !now) return false;
  return !isWithinBusinessHours(now, agent.workingHours as BusinessHours, timeZone || "Asia/Dubai");
}
