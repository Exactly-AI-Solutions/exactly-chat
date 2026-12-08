import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { env } from "@/config";

/**
 * Shared Bedrock provider instance (bedrock-runtime endpoint — see the
 * 2026-10-23 provider research: bedrock-runtime over bedrock-mantle, since
 * this app only needs synchronous Converse-shaped calls, no server-side
 * tools, async inference, or Projects/Workspaces).
 *
 * Model IDs on bedrock-runtime must be cross-region inference profile IDs
 * (the `us.` prefix below), not bare foundation-model IDs — confirmed by a
 * live probe against this account: a bare `anthropic.claude-sonnet-4-6` 400s
 * with "Invocation of model ID ... with on-demand throughput isn't
 * supported. Retry your request with the ID or ARN of an inference profile
 * that contains this model," while `us.anthropic.claude-sonnet-4-6` works.
 */
export const bedrock = createAmazonBedrock({
  apiKey: env.bedrockApiKey,
  region: env.bedrockRegion ?? "us-east-1",
});
