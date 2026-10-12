/**
 * Lead-desk tools.
 *
 * Banowi's agent calls shop tools (catalog, orders, payments, offers). Those
 * are not ported. These five wrap the same conversation engine the simulator
 * uses, so a model cannot qualify, search, route, offer slots, or hand off
 * by a path the guardrails do not already own. Offering slots does not
 * confirm a viewing. Requesting a handoff does not book one either.
 */

import type { Qualification, Listing, RouteAgent, Language, HandoffReason } from "../shared/types";
import { applyPatch, nextQuestion } from "../leads/qualification";
import type { KnowledgeHit } from "./knowledge";
import { permitValid, rankListings } from "../listings/listings";
import { pickAgent } from "../leads/routing";
import { productMode } from "../access/product-mode";
import {
  DEMO_BUSINESS_HOURS,
  DEMO_SLOT_RULES,
  VIEWING_SLOTS,
  viewingSlotsFor,
  type BusinessHours,
  type ClosedDates,
  type SlotRules,
  type ViewingSlot,
} from "../listings/slots";

export const LEAD_TOOL_NAMES = [
  "qualify",
  "search_listings",
  "search_knowledge",
  "route_to_agent",
  "offer_viewing_slots",
  "request_handoff",
] as const;

export type LeadToolName = (typeof LEAD_TOOL_NAMES)[number];

export interface SlotOfferInput {
  now?: Date;
  timeZone?: string;
  hours?: BusinessHours;
  rules?: SlotRules;
  closedDates?: ClosedDates | null;
}

export interface ToolContext {
  qualification: Qualification;
  listings: Listing[];
  agents: RouteAgent[];
  rrCursor: number;
  language: Language;
  leadPhone: string;
  brokerageName: string;
  /** YYYY-MM-DD, for permit expiry. */
  today?: string;
  /**
   * Chunks the API already retrieved for this turn with the turn's workspace id.
   * The tool never searches by itself, so a model-supplied workspace id has nothing to reach.
   */
  knowledge?: KnowledgeHit[];
  /** Product mode offers these hours. Demo mode ignores them and keeps the three fixed slots. */
  slots?: SlotOfferInput;
}

export type ToolResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

const HANDOFF_REASONS: HandoffReason[] = [
  "qualified",
  "negotiate",
  "legal",
  "mortgage_advice",
  "human",
  "viewing_confirm",
  "id_document",
  "visa",
  "abuse",
  "unanswered",
  "no_match",
];

export function runLeadTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): ToolResult {
  switch (name) {
    case "qualify":
      return qualify(args, ctx);
    case "search_listings":
      return searchListings(ctx);
    case "search_knowledge":
      return searchKnowledge(ctx);
    case "route_to_agent":
      return routeToAgent(args, ctx);
    case "offer_viewing_slots":
      return offerSlots(ctx);
    case "request_handoff":
      return requestHandoff(args);
    default:
      return { ok: false, error: `Unknown tool ${name}` };
  }
}

function qualify(args: Record<string, unknown>, ctx: ToolContext): ToolResult {
  const patch = patchFrom(args);
  const qualification = applyPatch(ctx.qualification, patch);
  const next = nextQuestion(qualification);
  return {
    ok: true,
    data: {
      qualification,
      nextQuestion: next,
      brokerageName: ctx.brokerageName,
    },
  };
}

/** Listings with a missing or expired permit are left out; the permit number travels with the rest. */
function searchListings(ctx: ToolContext): ToolResult {
  const describable = ctx.listings.filter((listing) => permitValid(listing, ctx.today));
  const matches = rankListings(ctx.qualification, describable, 3);
  return {
    ok: true,
    data: {
      listings: matches.map((row) => ({
        ref: row.listing.ref,
        title: row.listing.title,
        community: row.listing.community,
        building: row.listing.building,
        purpose: row.listing.purpose,
        bedrooms: row.listing.bedrooms,
        priceAed: row.listing.priceAed,
        alternative: row.alternative,
        ...(row.listing.permitNumber ? { permitNumber: row.listing.permitNumber } : {}),
      })),
    },
  };
}

function searchKnowledge(ctx: ToolContext): ToolResult {
  return {
    ok: true,
    data: {
      chunks: (ctx.knowledge ?? []).map((hit) => ({ id: hit.chunkId, sourceId: hit.sourceId, title: hit.title, text: hit.text })),
    },
  };
}

function routeToAgent(args: Record<string, unknown>, ctx: ToolContext): ToolResult {
  const area = typeof args.area === "string" ? args.area : ctx.qualification.area;
  const language = args.language === "ar" || args.language === "en" ? args.language : ctx.language;
  const decision = pickAgent({
    agents: ctx.agents,
    area,
    language,
    cursor: ctx.rrCursor,
  });
  return {
    ok: true,
    data: {
      agentId: decision.agent?.id ?? null,
      agentName: decision.agent?.name ?? null,
      agentPhone: decision.agent?.phone ?? null,
      reason: decision.reason,
      nextCursor: decision.nextCursor,
    },
  };
}

function offerSlots(ctx: ToolContext): ToolResult {
  const slots = productMode() ? productSlots(ctx.slots) : VIEWING_SLOTS;
  return {
    ok: true,
    data: {
      confirmed: false,
      slots: slots.map((slot) => ({
        id: slot.id,
        titleEn: slot.titleEn,
        titleAr: slot.titleAr,
      })),
      note: "A viewing is pending until the assigned agent confirms it.",
    },
  };
}

function productSlots(input?: SlotOfferInput): ViewingSlot[] {
  const rules: SlotRules = { ...(input?.rules ?? DEMO_SLOT_RULES), fixedDemoSlots: false };
  return viewingSlotsFor({
    now: input?.now,
    timeZone: input?.timeZone ?? "Asia/Dubai",
    hours: input?.hours ?? DEMO_BUSINESS_HOURS,
    rules,
    closedDates: input?.closedDates ?? null,
  });
}

function requestHandoff(args: Record<string, unknown>): ToolResult {
  const reason = typeof args.reason === "string" ? args.reason : "human";
  if (!HANDOFF_REASONS.includes(reason as HandoffReason)) {
    return { ok: false, error: "Unknown handoff reason" };
  }
  if (reason === "viewing_confirm") {
    return {
      ok: false,
      error: "The assistant cannot confirm a viewing. The assigned agent has to tap Confirm.",
    };
  }
  return {
    ok: true,
    data: {
      handoff: true,
      reason,
      viewingBooked: false,
    },
  };
}

function patchFrom(args: Record<string, unknown>): Partial<Qualification> {
  const patch: Partial<Qualification> = {};
  if (args.intent === "buy" || args.intent === "rent") patch.intent = args.intent;
  if (typeof args.budgetMinAed === "number") patch.budgetMinAed = args.budgetMinAed;
  if (typeof args.budgetMaxAed === "number") patch.budgetMaxAed = args.budgetMaxAed;
  if (typeof args.area === "string") patch.area = args.area as Qualification["area"];
  if (typeof args.bedrooms === "number") patch.bedrooms = args.bedrooms;
  if (
    args.timeline === "this_month" ||
    args.timeline === "1_3_months" ||
    args.timeline === "3_6_months" ||
    args.timeline === "browsing"
  ) {
    patch.timeline = args.timeline;
  }
  if (args.financing === "cash" || args.financing === "mortgage") patch.financing = args.financing;
  if (args.purpose === "live" || args.purpose === "invest") patch.purpose = args.purpose;
  return patch;
}
