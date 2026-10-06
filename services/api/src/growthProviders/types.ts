/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). Shared error type for
 * every Growth Engine provider abstraction below — mirrors
 * `notifications/types.ts`'s `NotificationError` exactly, deliberately a
 * SEPARATE class (not reused) so a `catch` can never accidentally treat a
 * transactional-email failure and a Growth Engine provider failure as the
 * same thing (ADR 0046 adjustment #7 — the two systems must stay
 * structurally separate).
 */
export type GrowthProviderErrorCategory = "not-configured" | "invalid-input" | "provider-error" | "rate-limit" | "unknown";

export class GrowthProviderError extends Error {
  readonly category: GrowthProviderErrorCategory;
  constructor(message: string, category: GrowthProviderErrorCategory) {
    super(message);
    this.name = "GrowthProviderError";
    this.category = category;
  }
}
