import type { LlmProviderName } from "../llm/llm";

const PROVIDERS = new Set(["openai", "gemini", "off"]);
const MODELS = new Set(["default", "gpt-4.1-mini", "gemini-3.5-flash-lite", "gemini-3.5-flash"]);

export function parseAiOverride(input: { provider?: string | null; model?: string | null }, geminiOk: boolean) {
  const provider = (input.provider ?? "").trim().toLowerCase();
  const model = (input.model ?? "").trim();
  if (provider && !PROVIDERS.has(provider)) return { ok: false as const, error: "provider" };
  if (model && !MODELS.has(model)) return { ok: false as const, error: "model" };
  if (provider === "gemini" && !geminiOk) return { ok: false as const, error: "gemini_not_disclosed" };
  return { ok: true as const, provider: provider || null, model: model || null };
}

export function effectiveProvider(input: {
  envProvider: LlmProviderName;
  platformProvider?: string | null;
  workspaceProvider?: string | null;
  killed: boolean;
}): LlmProviderName {
  if (input.killed) return "off";
  const workspace = input.workspaceProvider?.trim().toLowerCase();
  if (workspace === "openai" || workspace === "gemini" || workspace === "off") return workspace;
  const platform = input.platformProvider?.trim().toLowerCase();
  if (platform === "openai" || platform === "gemini" || platform === "off") return platform;
  return input.envProvider;
}
