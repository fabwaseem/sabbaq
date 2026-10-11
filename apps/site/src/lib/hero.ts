export type HeroFlags = {
  /** The lead's first message has arrived. */
  lead: boolean;
  typing: boolean;
  ai1: boolean;
  tick1: boolean;
  float1: boolean;
  quick: boolean;
  in2: boolean;
  ai2: boolean;
  tick2: boolean;
  system: boolean;
  float2: boolean;
};

const FINAL: HeroFlags = {
  lead: true,
  typing: false,
  ai1: true,
  tick1: true,
  float1: true,
  quick: true,
  in2: true,
  ai2: true,
  tick2: true,
  system: true,
  float2: true,
};

export function heroView(ms: number, motion: boolean): HeroFlags {
  if (!motion) return FINAL;
  const typing = (ms >= 250 && ms < 1450) || (ms >= 3550 && ms < 4750);
  return {
    lead: ms >= 120,
    typing,
    ai1: ms >= 1450,
    tick1: ms >= 1750,
    float1: ms >= 1750,
    quick: ms >= 2300,
    in2: ms >= 3300,
    ai2: ms >= 4750,
    tick2: ms >= 5050,
    system: ms >= 5300,
    float2: ms >= 5300,
  };
}
