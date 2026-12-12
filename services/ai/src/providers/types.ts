import type { PropertyImage, PropertyMetadata } from "@tallyvis/types";

/**
 * What every provider (mock or real) must implement. `raw` is deliberately
 * `unknown`, not `RawPropertyObservation` — a provider's raw output is
 * untrusted until `validateObservation.ts` has checked it; a provider is
 * not trusted to validate its own output. `meta` is optional,
 * non-sensitive operational data (Phase 12 — see
 * docs/decisions/0014-ai-real-world-refinement.md) used only for the dev
 * logging `services/ai/src/logging.ts` emits — never persisted, never
 * containing photos, prompts, or credentials.
 */
export interface AiProviderResultMeta {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  /** Anthropic's own `request-id` (via the SDK's `_request_id`) — safe, never contains request/response content, and is exactly the identifier Anthropic's own support asks for when diagnosing a specific call (2026-09 incident audit, docs/decisions/0025 Part 7: previously only ever captured on a THROWN provider error, never on a successful-but-suspicious response). */
  requestId?: string;
  /** Anthropic's own `stop_reason` for this response (e.g. "tool_use", "end_turn", "refusal") — distinguishes "the model called the tool as instructed" from every other way a response can end. */
  stopReason?: string | null;
  /** Whether the expected `report_property_observation` tool-use block was actually present in the response — `false` here (rather than the generic "malformed-response" error) pinpoints "the model responded but didn't call the tool" as its own diagnosable case. */
  toolUseFound?: boolean;
}

export interface AiProviderResult {
  raw: unknown;
  meta?: AiProviderResultMeta;
}

export interface AiProvider {
  /** For error messages and logging — never a secret, never provider-internal detail beyond a name. */
  readonly name: string;
  /** The resolved model identifier, when known ahead of the call — lets a FAILURE log line report which model was targeted, not just a successful one's `meta.model`. Never set for the mock provider. */
  readonly model?: string;
  analyzeProperty(images: PropertyImage[], metadata: PropertyMetadata): Promise<AiProviderResult>;
}

/**
 * Thrown by a provider (instead of a bare `Error`) when it wants
 * `services/ai`'s logging to categorize the failure — e.g. distinguishing
 * "not configured" from "the provider rejected our credentials" from "the
 * provider is rate-limiting us" in dev logs and, ultimately, in what the
 * UI tells the business. `message` is always the safe, user-facing string
 * a caller can display as-is (never a raw SDK error, never a secret).
 *
 * `detail` is a SEPARATE, server-log-only channel (never shown to a
 * customer/business, never returned across the Server Action boundary) for
 * exactly the kind of diagnosis a single generic category can't carry —
 * Anthropic's own request id and its own safe, developer-facing error
 * message text (which never echoes the API key or request content back).
 * Added after a production incident where every `invalid_request_error`
 * collapsed into the same "invalid-request" category with no way to tell,
 * from logs alone, WHICH invalid-request problem it actually was.
 */
export class AiProviderError extends Error {
  readonly category: AiErrorCategory;
  readonly detail?: string;

  constructor(message: string, category: AiErrorCategory, detail?: string) {
    super(message);
    this.name = "AiProviderError";
    this.category = category;
    this.detail = detail;
  }
}

export type AiErrorCategory =
  | "not-configured"
  | "authentication"
  | "rate-limit"
  | "billing" // Anthropic's own documented `billing_error` type (insufficient credits/plan issue) — distinct from rate-limit: retrying immediately never helps, the account itself needs attention.
  | "overloaded" // Anthropic's own documented `overloaded_error` type — the model is temporarily at capacity, distinct from this account being rate-limited.
  | "model-not-found" // the configured AI_PROVIDER_MODEL isn't a valid/callable model id for this account — an operator misconfiguration, not a per-request failure a retry fixes.
  | "invalid-request" // Anthropic's own documented `invalid_request_error` type — the request itself was malformed/rejected before any model inference ran (e.g. an API key not scoped to a workspace). An operator/account misconfiguration, not something a retry or a different photo fixes.
  | "timeout"
  | "connection"
  | "provider-error"
  | "refusal"
  | "malformed-response"
  | "invalid-response" // failed validateRawPropertyObservation — set by services/ai/src/index.ts, not a provider
  | "too-many-images" // input-bounds categories — set by services/api/src/services/aiAnalysis.ts, not a provider
  | "image-too-large"
  | "invalid-image"
  | "usage-limit" // TallyVis V2 Phase 3 — set by services/api/src/services/aiAnalysis.ts when `entitlements.ts`'s `enforceAiUsageAllowance` reports the business has used its full AI-estimate allowance for the current trial/billing period, or (Phase 4) when a global pool/demo ceiling is hit. Not a provider failure — the provider was never called.
  | "no-access" // TallyVis V2 Phase 3 — set by services/api/src/services/aiAnalysis.ts when `entitlements.ts`'s `requireAccess` reports the business has no active trial/subscription at all (expired trial, canceled, grandfathered-but-revoked, etc.). Not a provider failure — the provider was never called.
  | "in-progress" // TallyVis V2 Phase 4 — set by services/api/src/services/aiAnalysis.ts when a cross-process duplicate-request check finds an identical analysis already actively running elsewhere. Not a provider failure, and not a limit — the provider was deliberately NOT called a second time to protect against double-billing a single logical request.
  | "unknown";
