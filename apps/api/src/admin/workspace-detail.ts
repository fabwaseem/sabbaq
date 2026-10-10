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

export function presentWorkspaceIdentity(input: {
  id: string;
  slug: string;
  name: string;
  brandName: string | null;
  timezone: string;
  plan: string | null;
  billingStatus: string | null;
  currentStep: string | null;
  completed: string[];
  leads: number;
}) {
  return stripEnc({
    profile: { id: input.id, slug: input.slug, name: input.name, brandName: input.brandName, timezone: input.timezone },
    plan: { plan: input.plan, billingStatus: input.billingStatus },
    onboarding: { step: input.currentStep, completed: input.completed },
    usage: { leads: input.leads },
  });
}
