import { adminCan, tokenHealth } from "@sabbaq/core";

export function maskPhone(phone: string): string {
  const tail = phone.replace(/\D/g, "").slice(-4);
  return `••••${tail}`;
}

export function presentWorkspacePeople(
  input: {
    connections: Array<{
      phoneNumberId: string;
      displayNumber?: string | null;
      label?: string | null;
      isPrimary?: boolean;
      tokenExpiresAt?: Date | null;
      tokenIsValid?: boolean | null;
      tokenInvalid?: boolean;
      tokenCheckedAt?: Date | null;
      accessTokenEnc?: string | null;
    }>;
    templates: Array<{ name: string; language: string; status: string; error?: string | null }>;
    agents: Array<{ id: string; name: string; phone: string; active: boolean }>;
    members: Array<{ email: string; role: string }>;
  },
  role: string,
) {
  const unmask = adminCan(role, "support.unmask");
  const phone = (value: string | null | undefined) => {
    if (!value) return null;
    return unmask ? value : maskPhone(value);
  };
  return stripEnc({
    connections: input.connections.map((row) => ({
      phoneNumberId: row.phoneNumberId,
      displayNumber: phone(row.displayNumber),
      label: row.label ?? null,
      isPrimary: row.isPrimary === true,
      tokenHealth: tokenHealth({
        connected: true,
        expiresAt: row.tokenExpiresAt ?? null,
        isValid: row.tokenInvalid ? false : row.tokenIsValid,
        checkedAt: row.tokenCheckedAt ?? null,
      }),
    })),
    templates: input.templates,
    agents: input.agents.map((row) => ({ id: row.id, name: row.name, phone: phone(row.phone), active: row.active })),
    members: input.members,
  });
}

export function stripEnc<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripEnc(item)) as T;
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key.endsWith("Enc")) continue;
    out[key] = stripEnc(item);
  }
  return out as T;
}

export function presentWorkspaceContent(input: {
  listings: { active: number; total: number };
  sources: Array<{ id: string; kind: string; status: string; title: string; error: string | null; text?: string }>;
  persona: { tone: string | null; doNotSay: string[] };
  flags: { shadowMode: boolean; shadowForced: boolean; simulatorEnabled: boolean; founding: boolean; liveSince?: string | null };
  listingFeedStatus: string | null;
  listingFeedError: string | null;
}) {
  return {
    listings: input.listings,
    knowledge: input.sources.map((source) => ({
      id: source.id,
      kind: source.kind,
      status: source.status,
      title: source.title,
      error: source.error,
    })),
    persona: input.persona,
    flags: input.flags,
    listingFeedStatus: input.listingFeedStatus,
    listingFeedError: input.listingFeedError,
  };
}

export function presentWorkspaceHistory(
  input: {
    consent: { granted: number; withdrawn: number };
    costsUsd: number;
    audit: Array<{ id: string; action: string; createdAt: string }>;
    weekId: string | null;
    report?: unknown;
  },
  sections?: string,
) {
  const body = {
    consent: { granted: input.consent.granted, withdrawn: input.consent.withdrawn },
    costsUsd: input.costsUsd,
    audit: input.audit.slice(0, 50).map((row) => ({ id: row.id, action: row.action, createdAt: row.createdAt })),
    weekId: input.weekId,
  };
  if (!(sections ?? "").split(",").includes("reports")) return body;
  return { ...body, report: input.report ?? null };
}

export function presentWorkspaceIdentity(input: {
  id: string;
  slug: string;
  name: string;
  brandName: string | null;
  timezone: string;
  plan: string | null;
  billingStatus: string | null;
  paidUntil?: Date | null;
  currentStep: string | null;
  completed: string[];
  leads: number;
  month?: string | null;
  conversations?: number | null;
  conversationCap?: number | null;
}) {
  const trialCap =
    input.billingStatus === "trialing" &&
    input.conversationCap != null &&
    input.conversations != null &&
    input.conversations >= input.conversationCap;
  return stripEnc({
    profile: { id: input.id, slug: input.slug, name: input.name, brandName: input.brandName, timezone: input.timezone },
    plan: {
      plan: input.plan,
      billingStatus: input.billingStatus,
      ...(input.paidUntil ? { paidUntil: input.paidUntil.toISOString() } : {}),
    },
    onboarding: { step: input.currentStep, completed: input.completed },
    usage: {
      leads: input.leads,
      ...(input.conversations != null
        ? { month: input.month ?? null, conversations: input.conversations, cap: input.conversationCap ?? null, trialCap }
        : {}),
    },
  });
}
