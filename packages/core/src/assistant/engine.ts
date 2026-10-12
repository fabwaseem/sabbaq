import {
  agentCard,
  agentFollowUp,
  buildSummary,
  leadSaidLine,
  rememberLeadQuote,
  guardrailReply,
  identityAnswer,
  lostReply,
  matchesMessage,
  type CopyContext,
  noMatchMessage,
  offTopicReply,
  questionMessage,
  slotPendingMessage,
  viewingConfirmedMessage,
  viewingDeclinedMessage,
} from "../messaging/copy";
import { embedLatin, isolateQuote } from "../messaging/bidi";
import { answerFromListings, findMentioned, rankListings, sharedFact } from "../listings/listings";
import { extractFromText, extractionPatch, isLostIntent, isIdentityQuestion } from "../leads/extract";
import { classifyGuardrail, isBrokerageQuestion, type GuardrailKind } from "./guardrails";
import { checkWithAgentReply } from "./knowledge";
import { DEFAULT_SLA_MINUTES } from "../leads/sla";
import { productMode } from "../access/product-mode";
import { resolveReplyLanguage, shouldPersistLanguage } from "../leads/conversation-language";
import { assistantPaused, leadTurnReachesAssistant } from "../leads/handoff-policy";
import { detectLanguage } from "../leads/language";
import { faqAnswer, type FaqEntry } from "./faq";
import { disclosureDue, disclosureLine, type DisclosureCopy } from "./disclosure";
import { isMarketingConsent, isOptInSignal, isOptOutSignal, optInConfirmation, optInSource, optOutConfirmation, optOutSource } from "../leads/opt-out";
import { applyPatch, applySelection, isQualified, nextQuestion, type QuestionStep } from "../leads/qualification";
import { pickAgent } from "../leads/routing";
import type { WorkspaceArea } from "../leads/areas";
import { slotById, viewingStartsAt, type ViewingSlot } from "../listings/slots";
import type {
  AgentGender,
  DeskState,
  HandoffReason,
  Listing,
  Outbound,
  Qualification,
  RouteAgent,
  TurnInput,
  TurnResult,
} from "../shared/types";

export interface TurnArgs {
  state: DeskState;
  input: TurnInput;
  listings: Listing[];
  agents: RouteAgent[];
  rrCursor: number;
  brokerageName: string;
  leadPhone: string;
  /** Model extraction for this turn. Kept when the local parse is clearly lower. */
  modelBudget?: { min: number | null; max: number | null } | null;
  areas?: WorkspaceArea[];
  slots?: ViewingSlot[];
  areaLabels?: Record<string, string>;
  listingCounts?: Record<string, number>;
  now?: Date;
  timeZone?: string;
  questionSteps?: QuestionStep[] | null;
  faq?: FaqEntry | null;
  greetingEn?: string | null;
  greetingAr?: string | null;
  optOutEn?: string | null;
  optOutAr?: string | null;
  agentHint?: boolean;
  disclosureEn?: string | null;
  disclosureAr?: string | null;
  disclosureRequired?: boolean;
  /** Last message time before this turn. Used for the 30-day disclosure gap. */
  lastActivityAt?: Date | null;
  /** Product threads pause the assistant after AGENT/وكيل and a low-confidence handoff. */
  pauseOnHandoff?: boolean;
  slaMinutes?: number;
  /** Extra whole-message opt-out words. Built-in STOP still matches. */
  optOutKeywords?: readonly string[];
}

export function handleTurn(args: TurnArgs): { result: TurnResult; rrCursor: number } {
  let rrCursor = args.rrCursor;
  const state: DeskState = clone(args.state);
  const lead: Outbound[] = [];
  const agent: Outbound[] = [];
  const events: string[] = [];
  const qualificationBefore = clone(state.qualification);
  const text = args.input.text ?? "";
  if (!args.input.selectionId) {
    state.leadQuote = rememberLeadQuote(state.leadQuote, text);
  }

  const detected = args.input.selectionId ? null : detectLanguage(text);
  // A new thread's language is "en" only as a placeholder. The first Arabic
  // word, including STOP, is the lead's language. Later short replies stay put.
  const freshArabic = !state.greeted && state.language === "en" && detected === "ar";
  const resolved = resolveReplyLanguage({
    established: freshArabic ? null : state.language,
    detected,
    text: args.input.selectionId ? "" : text,
  });
  if (
    !args.input.selectionId &&
    (resolved === "en" || resolved === "ar") &&
    shouldPersistLanguage(state.language, resolved)
  ) {
    state.language = resolved;
    events.push(`language:${resolved}`);
  }

  const finish = (
    next: DeskState,
    nextLead: Outbound[],
    nextAgent: Outbound[],
    nextEvents: string[],
    cursor: number,
  ) => stampDisclosure(done(next, nextLead, nextAgent, nextEvents, cursor), args);

  if (state.optedOut && isOptInSignal(text, args.input.selectionId, args.input.buttonPayload)) {
    state.optedOut = false;
    lead.push({ text: optInConfirmation(state.language), verbatim: true });
    events.push("opt_in");
    events.push(optInSource(text, args.input.selectionId, args.input.buttonPayload) === "button" ? "opt_in_button" : "opt_in_keyword");
    return finish(state, lead, [], events, rrCursor);
  }
  if (state.optedOut) return finish(state, [], [], events, rrCursor);
  if (isOptOutSignal(text, args.input.selectionId, args.input.buttonPayload, args.optOutKeywords)) {
    state.optedOut = true;
    const custom = state.language === "ar" ? args.optOutAr : args.optOutEn;
    lead.push({ text: optOutConfirmation(state.language, custom, args.brokerageName), verbatim: true });
    events.push("opt_out");
    events.push(optOutSource(text, args.input.selectionId, args.input.buttonPayload) === "button" ? "opt_out_button" : "opt_out_keyword");
    return finish(state, lead, [], events, rrCursor);
  }
  if (isMarketingConsent(args.input.selectionId)) events.push("marketing_consent");
  if (state.humanHeld) return finish(state, [], [], events, rrCursor);

  let locked: Array<keyof Qualification> = [];
  if (args.input.selectionId) {
    const applied = applySelection(state.qualification, args.input.selectionId, args.areas);
    state.qualification = applied.qualification;
    locked = applied.locked;
  }

  const guard = classifyGuardrail(text, { selectionId: args.input.selectionId });
  const extraction = extractFromText(text, args.areas);
  const patch = extractionPatch(extraction);
  if (guard === "negotiate") {
    patch.budgetMinAed = null;
    patch.budgetMaxAed = null;
  }
  state.qualification = applyPatch(state.qualification, patch, locked);
  const budgetLocked = locked.includes("budgetMinAed") || locked.includes("budgetMaxAed");
  if (
    !budgetLocked &&
    guard !== "negotiate" &&
    (extraction.budgetMinAed != null || extraction.budgetMaxAed != null)
  ) {
    const kept = preferModelBudget(extraction, args.modelBudget);
    state.qualification.budgetMinAed = kept.min;
    state.qualification.budgetMaxAed = kept.max;
  }
  applyListingHints(state, text, args.listings);

  if (args.input.selectionId?.startsWith("slot:")) {
    const slotted = takeSlot(state, args, lead, agent, events);
    if (slotted) {
      rrCursor = slotted.rrCursor;
      return finish(state, lead, agent, events, rrCursor);
    }
  }

  if (isLostIntent(text) && !args.input.selectionId) {
    state.status = "lost";
    state.pendingQuestion = null;
    lead.push(lostReply(state.language, args.brokerageName));
    if (state.handoffSent) {
      agent.push(agentFollowUp(`Lead ${args.leadPhone} said they are not interested.`));
    }
    events.push("lost");
    return finish(state, lead, agent, events, rrCursor);
  }

  if (guard === "off_topic" && !args.faq) {
    state.qualification = qualificationBefore;
    const redirect = offTopicReply(state.language, args.brokerageName);
    if (state.pendingQuestion && state.status === "qualifying") {
      const again = questionMessage(
        state.pendingQuestion,
        state.language,
        state.qualification,
        args.brokerageName,
        false,
        undefined,
        copyContext(args),
      );
      lead.push({
        text: `${redirect.text}\n\n${again.text}`,
        interactive: again.interactive,
        verbatim: true,
      });
    } else {
      lead.push(redirect);
    }
    events.push("off_topic");
    return finish(state, lead, agent, events, rrCursor);
  }

  if (isGuardrailHandoff(guard)) {
    const assigned = assignAgent(state, args, rrCursor);
    rrCursor = assigned.rrCursor;
    const reason = guard as HandoffReason;
    const agentName = state.agentName ?? "a RERA-registered agent";
    state.handoffReason = reason;
    state.status = "handed_off";
    state.pendingQuestion = null;
    const reply = guardrailReply(
      reason as Exclude<HandoffReason, "qualified" | "unanswered" | "no_match">,
      state.language,
      agentName,
      assignedGender(state, args.agents),
      args.pauseOnHandoff && reason === "human" ? (args.slaMinutes ?? DEFAULT_SLA_MINUTES) : null,
    );
    if (args.pauseOnHandoff && reason === "human") state.humanHeld = true;
    lead.push({ text: withIntro(state, args.brokerageName, reply), verbatim: true });
    state.greeted = true;
    pushHandoff(state, args, agent, events, reason);
    return finish(state, lead, agent, events, rrCursor);
  }

  if (isBrokerageQuestion(text) && !args.faq && !args.input.selectionId) {
    const assigned = assignAgent(state, args, rrCursor);
    rrCursor = assigned.rrCursor;
    state.handoffReason = "unanswered";
    state.status = "handed_off";
    state.pendingQuestion = null;
    lead.push({ text: withIntro(state, args.brokerageName, checkWithAgentReply(state.language)), verbatim: true });
    state.greeted = true;
    pushHandoff(state, args, agent, events, "unanswered");
    return finish(state, lead, agent, events, rrCursor);
  }

  if (isIdentityQuestion(text) && !args.input.selectionId) {
    const next = nextQuestion(state.qualification, args.questionSteps);
    const extra = next
      ? questionMessage(next, state.language, state.qualification, args.brokerageName, false, undefined, copyContext(args))
      : null;
    lead.push({
      text: [identityAnswer(state.language, args.brokerageName), extra?.text]
        .filter(Boolean)
        .join("\n\n"),
      interactive: extra?.interactive,
      verbatim: true,
    });
    state.greeted = true;
    state.pendingQuestion = next;
    if (state.status === "new") state.status = "qualifying";
    events.push("identity");
    return finish(state, lead, agent, events, rrCursor);
  }

  if (assistantPaused(state.handoffSent) && !leadTurnReachesAssistant(state.handoffSent, args.input.selectionId)) {
    const agentName = state.agentName ?? "Your agent";
    lead.push({
      text:
        state.language === "ar"
          ? `طلبك عند ${embedLatin(agentName)}. أي شي عن السعر أو تأكيد المعاينة يرجعله.`
          : `${agentName} already has this. Anything on price or confirming the viewing goes to them.`,
      verbatim: true,
    });
    agent.push(agentFollowUp(`Lead ${args.leadPhone} wrote: ${isolateQuote(text)}`));
    return finish(state, lead, agent, events, rrCursor);
  }

  const pendingBefore = args.state.pendingQuestion;
  const upcoming = nextQuestion(state.qualification, args.questionSteps);
  if (args.faq && !args.input.selectionId) {
    const answer = faqAnswer(args.faq, state.language);
    if (answer) {
      lead.push({ text: answer, verbatim: true });
      events.push("faq");
    }
  }
  if (pendingBefore && upcoming === pendingBefore && !args.input.selectionId) {
    state.deflections += 1;
  } else {
    state.deflections = 0;
  }

  if (state.deflections >= 3) {
    const assigned = assignAgent(state, args, rrCursor);
    rrCursor = assigned.rrCursor;
    state.handoffReason = "unanswered";
    state.status = "handed_off";
    state.pendingQuestion = null;
    const agentName = state.agentName ?? "an agent";
    const wait = args.slaMinutes ?? DEFAULT_SLA_MINUTES;
    const when = args.pauseOnHandoff
      ? state.language === "ar"
        ? ` يرد خلال ${wait} دقيقة.`
        : ` They reply within ${wait} minutes.`
      : "";
    if (args.pauseOnHandoff) state.humanHeld = true;
    const textOut =
      state.language === "ar"
        ? `عشان ما نطوّل عليك، حوّلت اللي وصلني إلى ${embedLatin(agentName)}.${when}`
        : `So we don't keep you going in circles, I've handed what I have to ${agentName}.${when}`;
    lead.push({ text: withIntro(state, args.brokerageName, textOut), verbatim: true });
    state.greeted = true;
    pushHandoff(state, args, agent, events, "unanswered");
    return finish(state, lead, agent, events, rrCursor);
  }

  if (upcoming) {
    const fact = answerFromListings(text, args.listings, state.language) ?? undefined;
    lead.push(
      questionMessage(
        upcoming,
        state.language,
        state.qualification,
        args.brokerageName,
        !state.greeted,
        fact,
        copyContext(args),
      ),
    );
    state.greeted = true;
    state.pendingQuestion = upcoming;
    state.status = state.status === "new" ? "qualifying" : state.status;
    if (state.status === "handed_off") state.status = "qualifying";
    events.push(`ask:${upcoming}`);
    return finish(state, lead, agent, events, rrCursor);
  }

  const matches = rankListings(state.qualification, args.listings, 3);
  state.offeredListingRefs = matches.map((row) => row.listing.ref);
  const assigned = assignAgent(state, args, rrCursor);
  rrCursor = assigned.rrCursor;
  const agentName = state.agentName ?? "an agent";
  state.pendingQuestion = null;
  state.handoffReason = matches.length ? "qualified" : "no_match";
  state.status = "handed_off";
  if (matches.length) {
    lead.push(
      matchesMessage(
        state.language,
        matches,
        agentName,
        args.brokerageName,
        !state.greeted,
        assignedGender(state, args.agents),
        args.slots,
        args.areaLabels,
        copyContext(args),
      ),
    );
    state.slotsOffered = true;
    events.push("listings");
  } else {
    lead.push(noMatchMessage(state.language, agentName, args.brokerageName));
    events.push("no_match");
  }
  state.greeted = true;
  events.push("qualified");
  pushHandoff(state, args, agent, events, state.handoffReason);
  return finish(state, lead, agent, events, rrCursor);
}

export function handleAgentAction(args: {
  state: DeskState;
  action: "ack" | "confirm" | "decline";
  agentName: string;
  agentGender?: AgentGender | null;
  /** Kept for callers. Confirmation does not resolve the appointment time. */
  now?: Date;
}): { state: DeskState; lead: Outbound[]; error?: string } {
  const state: DeskState = clone(args.state);
  if (args.action === "ack") {
    state.agentAcknowledged = true;
    return { state, lead: [] };
  }
  if (args.action === "confirm") {
    if (!state.viewing) {
      return { state, lead: [], error: "The lead has not picked a slot yet." };
    }
    if (state.viewing.status === "declined") {
      return { state, lead: [], error: "This slot was declined." };
    }
    const startsAt = state.viewing.startsAt;
    state.viewing = { ...state.viewing, status: "confirmed", ...(startsAt ? { startsAt } : {}) };
    state.status = "viewing_booked";
    state.agentAcknowledged = true;
    const label = state.language === "ar" ? state.viewing.labelAr : state.viewing.labelEn;
    return {
      state,
      lead: [viewingConfirmedMessage(state.language, label, args.agentName)],
    };
  }
  if (!state.viewing || state.viewing.status === "confirmed") {
    return { state, lead: [], error: "There is no open slot to decline." };
  }
  state.viewing = { ...state.viewing, status: "declined" };
  state.agentAcknowledged = true;
  return { state, lead: [viewingDeclinedMessage(state.language, args.agentName, args.agentGender ?? null)] };
}

function takeSlot(
  state: DeskState,
  args: TurnArgs,
  lead: Outbound[],
  agent: Outbound[],
  events: string[],
): { rrCursor: number } | null {
  const slot = slotById(args.input.selectionId ?? "", args.slots);
  if (!slot) return null;
  if (state.viewing?.status === "confirmed") {
    lead.push(
      viewingConfirmedMessage(
        state.language,
        state.language === "ar" ? state.viewing.labelAr : state.viewing.labelEn,
        state.agentName ?? "the agent",
      ),
    );
    return { rrCursor: args.rrCursor };
  }
  const startsAt = viewingStartsAt(slot.id, args.now ?? new Date());
  state.viewing = {
    slotId: slot.id,
    labelEn: slot.labelEn,
    labelAr: slot.labelAr,
    status: "pending",
    ...(startsAt ? { startsAt } : {}),
  };
  const assigned = assignAgent(state, args, args.rrCursor);
  const agentName = state.agentName ?? "the agent";
  const label = state.language === "ar" ? slot.labelAr : slot.labelEn;
  lead.push(slotPendingMessage(state.language, label, agentName, assignedGender(state, args.agents)));
  state.slotsOffered = true;
  if (!state.handoffSent) {
    state.status = isQualified(state.qualification, args.questionSteps) ? "handed_off" : state.status;
    state.handoffReason = state.handoffReason ?? "qualified";
  }
  pushHandoff(state, args, agent, events, state.handoffReason ?? "qualified");
  events.push("viewing_requested");
  return { rrCursor: assigned.rrCursor };
}

function assignAgent(
  state: DeskState,
  args: TurnArgs,
  rrCursor: number,
): { rrCursor: number } {
  if (state.agentId) {
    const existing = args.agents.find((agent) => agent.id === state.agentId && agent.active);
    if (existing) {
      state.agentName = existing.name;
      return { rrCursor };
    }
  }
  const offered = new Set(state.offeredListingRefs);
  const listingAgentId = args.listings.find((listing) => offered.has(listing.ref) && listing.agentId)?.agentId ?? null;
  const decision = pickAgent({
    agents: args.agents,
    area: state.qualification.area,
    language: state.language,
    cursor: rrCursor,
    now: args.now,
    timeZone: args.timeZone,
    listingAgentId,
  });
  if (decision.agent) {
    state.agentId = decision.agent.id;
    state.agentName = decision.agent.name;
    state.routeReason = decision.reason;
  }
  return { rrCursor: decision.nextCursor };
}

function pushHandoff(
  state: DeskState,
  args: TurnArgs,
  agent: Outbound[],
  events: string[],
  reason: HandoffReason,
) {
  const matches = rankListings(state.qualification, args.listings, 3);
  const summary = buildSummary(state.qualification);
  const quote = state.leadQuote;
  if (!state.handoffSent) {
    agent.push(
      agentCard({
        brokerageName: args.brokerageName,
        leadPhone: args.leadPhone,
        language: state.language,
        qualification: state.qualification,
        summary,
        leadQuote: quote,
        listings: matches.map((row) => row.listing),
        alternativeRefs: matches.filter((row) => row.alternative && !row.overBudget).map((row) => row.listing.ref),
        overBudgetRefs: matches.filter((row) => row.overBudget).map((row) => row.listing.ref),
        viewingLabel: state.viewing?.labelEn ?? null,
        reason,
      }),
    );
    state.handoffSent = true;
    events.push(`handoff:${reason}`);
    return;
  }
  agent.push(
    agentFollowUp(
      [
        `Update — ${args.leadPhone}`,
        summary,
        leadSaidLine(quote),
        state.viewing ? `Slot: ${state.viewing.labelEn} (${state.viewing.status})` : "No slot yet.",
      ]
        .filter((line) => line != null)
        .join("\n"),
      Boolean(state.viewing && state.viewing.status !== "declined"),
    ),
  );
}

/** A local parse under 80% of the model max is a miss, not a new lower budget. */
function preferModelBudget(
  extraction: { budgetMinAed: number | null; budgetMaxAed: number | null },
  model: { min: number | null; max: number | null } | null | undefined,
): { min: number | null; max: number | null } {
  const localMax = extraction.budgetMaxAed;
  const modelMax = model?.max ?? null;
  const modelMin = model?.min ?? null;
  if (localMax != null && modelMax != null && modelMin != null && localMax < Math.round(modelMax * 0.8)) {
    return { min: modelMin, max: modelMax };
  }
  return { min: extraction.budgetMinAed, max: extraction.budgetMaxAed };
}

function assignedGender(state: DeskState, agents: RouteAgent[]): AgentGender | null {
  const agent = agents.find((item) => item.id === state.agentId);
  if (agent?.gender === "female" || agent?.gender === "male") return agent.gender;
  return null;
}

function applyListingHints(state: DeskState, text: string, listings: Listing[]) {
  const mentioned = findMentioned(text, listings);
  const area = sharedFact(mentioned, (listing) => listing.community);
  if (area && !state.qualification.area) state.qualification.area = area;
  const beds = sharedFact(mentioned, (listing) => listing.bedrooms);
  if (beds != null && state.qualification.bedrooms == null) state.qualification.bedrooms = beds;
}

function withIntro(state: DeskState, brokerageName: string, text: string): string {
  if (state.greeted) return text;
  const intro =
    state.language === "ar"
      ? `أنا المساعد في ${embedLatin(brokerageName)}.`
      : `I'm the assistant for ${brokerageName}.`;
  return `${intro}\n\n${text}`;
}

function isGuardrailHandoff(guard: GuardrailKind): boolean {
  return (
    guard === "negotiate" ||
    guard === "legal" ||
    guard === "mortgage_advice" ||
    guard === "human" ||
    guard === "viewing_confirm" ||
    guard === "visa" ||
    guard === "abuse" ||
    (guard === "id_document" && productMode())
  );
}

function copyContext(args: TurnArgs): CopyContext | undefined {
  if (!args.areas && !args.slots && !args.areaLabels && !args.listingCounts && !args.greetingEn && !args.greetingAr && !args.agentHint) return undefined;
  return {
    areas: args.areas,
    slots: args.slots,
    areaLabels: args.areaLabels,
    listingCounts: args.listingCounts,
    greetingEn: args.greetingEn,
    greetingAr: args.greetingAr,
    agentHint: args.agentHint,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stampDisclosure(
  turned: { result: TurnResult; rrCursor: number },
  args: TurnArgs,
): { result: TurnResult; rrCursor: number } {
  const { state, lead, events } = turned.result;
  if (events.includes("opt_out") || events.includes("opt_in") || lead.length === 0) return turned;
  const now = args.now ?? new Date();
  if (!disclosureDue(state, now, args.lastActivityAt ?? null)) return turned;
  const line = disclosureLine(state.language, args.brokerageName, disclosureCopy(args));
  if (!line) return turned;
  // The desk prepends this after polish. Doing it here lets the model drop the line
  // and still mark the lead as disclosed.
  turned.result.disclosure = line;
  events.push("disclosure");
  return turned;
}

function disclosureCopy(args: TurnArgs): DisclosureCopy {
  return {
    disclosureEn: args.disclosureEn,
    disclosureAr: args.disclosureAr,
    disclosureRequired: args.disclosureRequired,
  };
}

function done(
  state: DeskState,
  lead: Outbound[],
  agent: Outbound[],
  events: string[],
  rrCursor: number,
): { result: TurnResult; rrCursor: number } {
  return { result: { state, lead, agent, events }, rrCursor };
}
