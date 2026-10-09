import { productMode } from "@sabbaq/core";

const DISCLOSED = new Set(["1", "true", "yes", "on"]);

export const GEMINI_BLOCKED_WARNING =
  "GEMINI_API_KEY is set in product mode without LLM_GEMINI_DISCLOSED=true. Gemini will not be used.";

export const GEMINI_ONLY_LLM_FAULT =
  "GEMINI_API_KEY is set in product mode without LLM_GEMINI_DISCLOSED=true, and it is the only configured LLM";

export function geminiDisclosed(env: NodeJS.ProcessEnv = process.env): boolean {
  return DISCLOSED.has((env.LLM_GEMINI_DISCLOSED ?? "").trim().toLowerCase());
}

export function geminiKeyPresent(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean((env.GEMINI_API_KEY ?? "").trim());
}

export function openaiKeyPresent(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean((env.OPENAI_API_KEY ?? "").trim());
}

/** Demo mode can use Gemini. Product mode requires LLM_GEMINI_DISCLOSED. */
export function geminiUsable(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!geminiKeyPresent(env)) return false;
  if (!productMode(env)) return true;
  return geminiDisclosed(env);
}

export function geminiBlockedWarning(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!productMode(env)) return null;
  if (!geminiKeyPresent(env) || geminiDisclosed(env)) return null;
  return GEMINI_BLOCKED_WARNING;
}

/** Fail startup only when product mode has Gemini and no other LLM, and disclosure is off. */
export function llmStartupFault(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!geminiBlockedWarning(env)) return null;
  if (openaiKeyPresent(env)) return null;
  return GEMINI_ONLY_LLM_FAULT;
}
