import type { Language, RouteAgent } from "./types";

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
}): RouteDecision {
  const active = input.agents
    .filter((agent) => agent.active)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (active.length === 0) {
    return { agent: null, nextCursor: input.cursor, reason: "no active agents" };
  }

  const areaAndLang = active.filter(
    (agent) =>
      !!input.area &&
      agent.areas.includes(input.area) &&
      agent.languages.includes(input.language),
  );
  const areaOnly = active.filter((agent) => !!input.area && agent.areas.includes(input.area));
  const langOnly = active.filter((agent) => agent.languages.includes(input.language));

  let pool = active;
  let reason = "round-robin";
  if (areaAndLang.length) {
    pool = areaAndLang;
    reason = `area + language (${input.area}, ${input.language})`;
  } else if (areaOnly.length) {
    pool = areaOnly;
    reason = `area (${input.area})`;
  } else if (langOnly.length) {
    pool = langOnly;
    reason = `language (${input.language})`;
  }

  const index = ((input.cursor % pool.length) + pool.length) % pool.length;
  const agent = pool[index];
  return { agent, nextCursor: input.cursor + 1, reason };
}
