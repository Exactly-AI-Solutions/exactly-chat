import "server-only";
import type { LanguageModel } from "ai";
import { anthropic, createAnthropic } from "@ai-sdk/anthropic";
import { bedrock } from "@/lib/bedrock";
import { env } from "@/config";
import type { ModelConfig } from "@/lib/data";

/**
 * Second Anthropic provider instance, keyed to ANTHROPIC_API_KEY_2 — opt-in
 * per client via widget_config.model.apiKey: "secondary" (Corgi, 2026-10-28),
 * so its usage/billing never lands on the default key. `anthropic` (the
 * default export) already reads ANTHROPIC_API_KEY itself; every other
 * client keeps using that and never touches this instance.
 */
const anthropicSecondary = createAnthropic({ apiKey: env.anthropicApiKey2 });

function anthropicProvider(model: ModelConfig) {
  return model.apiKey === "secondary" ? anthropicSecondary : anthropic;
}

/**
 * Resolve a client's per-client `ModelConfig` (data.ts) to an actual AI SDK
 * model instance, picking the provider the config names. Keeps provider
 * selection in one place so route.ts and hybrid.ts don't each special-case it.
 */
export function resolveChatModel(model: ModelConfig): LanguageModel {
  return model.provider === "anthropic" ? anthropicProvider(model)(model.chatModel) : bedrock(model.chatModel);
}

export function resolveRerankModel(model: ModelConfig): LanguageModel {
  return model.provider === "anthropic" ? anthropicProvider(model)(model.rerankModel) : bedrock(model.rerankModel);
}
