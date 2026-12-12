# PROPOSED — Pressure washing as TallyVis's second industry

**Status:** Draft — pending owner review. Not an accepted ADR. Deliberately
left unnumbered: this was authored in an isolated worktree
(`tallyvis-pressure-washing`, branch `feature/v2-pressure-washing`) in
parallel with another agent's Phase 5A production-hardening work in the
primary workspace, and ADR numbers are assigned sequentially off `main`.
Renumber and re-file under `docs/decisions/00NN-...md` once accepted, after
Phase 5A has landed.

**Scope note:** this document only covers architecture and an isolated,
database-free pricing-engine implementation. No shared application code
(apps, services/api, services/ai) has been modified. Gutter cleaning is
explicitly excluded per the assignment brief.

---

## A. Existing industry architecture — findings

TallyVis today supports exactly one vertical, window cleaning, modeled as a
**discriminated union with one member** rather than a true multi-industry
system. The extension points already exist structurally but are not yet
exercised by a second case:

- `packages/types`: `JobCharacteristics = WindowCleaningCharacteristics`,
  `PricingRules = WindowCleaningPricingRules`. Both are already written as
  unions (`export type JobCharacteristics = WindowCleaningCharacteristics;`)
  specifically so a second member can be added later — the comment above
  `WindowCleaningCharacteristics` says as much. `PropertyMetadata.vertical`
  and `PricingConfiguration.industry` are already generically typed off
  `JobCharacteristics["vertical"]`/`PricingRules["vertical"]`, not hardcoded
  strings.
- `packages/pricing`: `calculateEstimate()` (the one canonical pricing entry
  point) `switch`es on `characteristics.vertical` with a `never`-exhaustive
  default — the right shape for a registry, just one case deep today.
  `validateCharacteristics()` switches the same way. `validatePricingRules()`
  and `validatePricingConfiguration()` are **not** written generically —
  `validatePricingConfiguration` only branches on
  `config.rules.vertical === "window-cleaning"` with no real switch, and
  `services/api/src/services/pricing.ts`'s `saveNewPricingConfigurationVersion`
  takes a bare `WindowCleaningPricingRules`, not the `PricingRules` union —
  these would need generalizing, not just extending.
- `services/ai`: `RawPropertyObservation` (the AI's own internal contract,
  separate from `JobCharacteristics`) is hardcoded to
  `vertical: "window-cleaning"` with zero abstraction — no union, no
  per-vertical schema selection. `reconcile.ts`'s `reconcileObservation()` is
  one monolithic function with no vertical branch at all. `providers/anthropic.ts`'s
  tool schema and system/user prompt text are written entirely in terms of
  windows, panes, screens, and tracks. This is the deepest, most
  single-vertical-coupled layer in the codebase.
- `apps/app`: `estimator/industry-config.ts` is the one place that already
  looks like a real registry — `IndustryConfig` + `INDUSTRY_CONFIGS: Record<string, IndustryConfig>`
  + `getIndustryConfig(vertical)` — but it only configures estimator UX copy
  (photo guidance, service-preference questions), not characteristics,
  pricing, or AI schema. `JobCharacteristicsFields.tsx`, `PricingRulesForm.tsx`,
  `CharacteristicsEditor.tsx`, and `defaultWindowCleaningCharacteristics()`
  are all written directly against `WindowCleaningCharacteristics`/
  `WindowCleaningPricingRules` with no abstraction layer at all.
- `services/api`: `Business.defaultIndustry` is typed as the literal
  `"window-cleaning"` (not even `string`) and every insert path in
  `repositories/businesses.ts` hardcodes that literal. Interestingly, the
  onboarding wizard's stage sequence (`services/onboarding.ts`) already
  reserves an `"industry"` stage — but today it's a bare confirmation
  timestamp (`onboardingIndustrySelectedAt`) with no real selector behind
  it; nothing actually lets a business choose. `services/aiAnalysis.ts`
  independently hardcodes `vertical: "window-cleaning"` when building the
  `PropertyMetadata` it hands to `@tallyvis/ai`.
- **The database schema already anticipates multiple industries** even
  though no app code uses that generality yet: `businesses.default_industry`
  and `pricing_configurations.industry` are both plain `TEXT` columns, not
  constrained to one value.

**Conclusion:** the `packages/types` → `packages/pricing` boundary is close
to registry-ready; `services/ai`'s AI-schema/prompt layer and `apps/app`'s
UI layer are not, and are the bulk of the real integration work.

## B. Proposed modular industry architecture

Keep the same discriminated-union shape `packages/types` already uses —
don't introduce a parallel "industry registry" type system that duplicates
it. Concretely, once this proposal is approved:

1. **`packages/types`**: add `PressureWashingCharacteristics` to the
   `JobCharacteristics` union and `PressureWashingPricingRules` to the
   `PricingRules` union (both types already exist standalone — see §H).
2. **`packages/pricing`**: add the `"pressure-washing"` case to
   `calculateEstimate()`'s and `validateCharacteristics()`'s switches
   (calling the already-implemented `calculatePressureWashingEstimate`/
   `validatePressureWashingCharacteristics`). Generalize
   `validatePricingConfiguration`/`saveNewPricingConfigurationVersion` to
   switch on `rules.vertical` the same way, rather than being hardcoded to
   window cleaning — this is the one real gap in the existing "union-ready"
   design.
3. **`packages/config`** (new): a genuine cross-cutting industry registry —
   `INDUSTRIES: Record<Vertical, IndustryDefinition>` — that both `apps/app`
   and `services/api` import, replacing `apps/app`'s client-only
   `industry-config.ts` as the single place a vertical's display name,
   estimator UX config, and default/starter pricing rules live. This is
   where "vertical-specific behavior belongs in `packages/config`," per
   CLAUDE.md's existing module-boundary rule 5, actually gets honored for
   pricing config too, not just estimator copy.
4. **`services/ai`**: generalize `RawPropertyObservation` into a
   discriminated union (`RawWindowCleaningObservation` becomes the renamed
   existing shape; `RawPressureWashingObservation` added — see §D),
   `reconcileObservation()` switches on `observation.vertical`, and the
   Anthropic provider selects a tool schema + prompt per vertical rather
   than hardcoding one. This is the largest real engineering lift in the
   whole plan.
5. **`services/api`**: `Business.defaultIndustry` becomes a real `Vertical`
   (not a literal), chosen during onboarding's existing `"industry"` stage
   (finally giving that stage real behavior), and
   `getActiveConfigurationForBusiness`/`saveNewPricingConfigurationVersion`
   stop assuming window cleaning.
6. **`apps/app`**: `JobCharacteristicsFields.tsx`/`PricingRulesForm.tsx`/
   `CharacteristicsEditor.tsx` become vertical-dispatching components (one
   subcomponent per vertical, selected off `characteristics.vertical`/
   `rules.vertical`), not rewritten as one generic form — window cleaning's
   fields and pressure washing's multi-service-area fields are shaped too
   differently to share a form.

This is additive at every layer — no existing window-cleaning code path
changes behavior, only gains a sibling case.

## C. Pressure washing pricing model (implemented, isolated — see §H)

Modeled as **one estimate containing multiple service areas** (driveway,
sidewalk, patio, pool deck, house exterior), because real pressure-washing
jobs are routinely multi-service ("drive, walk, and patio together") in a
way window cleaning's single characteristics-per-job model doesn't need to
handle. Per service area:

- `serviceType`: `driveway | sidewalk | patio | pool-deck | house-exterior`
- `surfaceMaterial`: concrete, pavers, natural stone, brick, asphalt,
  wood/composite decking, vinyl/fiber-cement/stucco/brick siding, other
- `washMethod`: `pressure | soft` — soft washing (low pressure + chemical)
  is the correct method for siding/stucco and is modeled per-area, not as a
  job-wide flag, since a job commonly mixes a pressure-washed driveway with
  a soft-washed house exterior
- `condition`: reuses the existing `good | fair | poor` scale (visible
  staining/algae/mold severity) rather than inventing a parallel one
- `accessibility`: reuses the existing `easy | moderate | difficult` scale
- `squareFootage` + `measurementSource` (see §G — the measurement safeguard)
- `selectedAddOnIds`: per-area add-ons (e.g. rust-stain treatment)

Pricing rules support exactly what the brief asked for:

- **Per-square-foot** OR **flat-rate** per service type (`useFlatRate` flag)
- **Minimum service charge** per service type, applied before a job-wide
  **minimum job price** floor (mirrors window cleaning's own minimum-job
  pattern)
- **Surface material multipliers** and **condition multipliers**, applied
  multiplicatively alongside the existing accessibility multiplier
- **Soft-wash surcharge** per service type
- **Add-on services** — a generic `{ id, label, price }` catalog rather than
  hardcoded add-on types, so a business can define its own (sealing, rust
  treatment, efflorescence treatment, etc.) without a schema change
- **Multi-service estimates** — the core structural feature, not an
  afterthought
- **Travel fee**, same as window cleaning

See `packages/pricing/src/pressureWashing.ts` for the full calculation and
`packages/pricing/src/__tests__/pressureWashing.test.ts` for verified
behavior (single area, multi-area, flat rate, soft-wash surcharge, add-ons,
per-service and job-wide minimums, unknown-add-on/unconfigured-rate error
handling).

## D. Proposed AI analysis schema

Mirrors `services/ai`'s existing `RawPropertyObservation` shape
(`ObservedValue<T>` + `EvidenceAssessment`) rather than inventing a new
uncertainty model:

```ts
interface RawPressureWashingObservation {
  vertical: "pressure-washing";
  detectedAreas: {
    serviceType: ObservedValue<PressureWashingServiceType>;
    surfaceMaterial: ObservedValue<PressureWashingSurfaceMaterial>;
    condition: ObservedValue<ConditionLevel>;
    /**
     * Deliberately NOT squareFootage. An ordinary photo has no reliable
     * scale reference, so the model may only ever classify a RELATIVE size
     * tier — never claim a real-world measurement. See §G.
     */
    approximateSizeTier: ObservedValue<"small" | "medium" | "large">;
  }[];
  overallConfidence: ConfidenceLevel;
  warnings: string[];
  evidence: EvidenceAssessment; // reused as-is
}
```

The critical departure from the window-cleaning schema: there is **no
`squareFootage` field for the AI to fill in at all**, in any status
(`observed`/`uncertain`/`unknown`). Giving the model a numeric field it can
mark `"observed"` invites exactly the failure mode ADR 0023 (guided-capture
evidence confidence) already had to defend against for window counts — a
confidently-stated number that photo evidence can't actually support — and
square-footage estimation from an uncalibrated photo is strictly less
reliable than counting discrete windows. `approximateSizeTier` gives the
model a way to be useful (steering the customer's manual-measurement UI
toward a sensible default range) without ever producing a number that could
leak into pricing unconfirmed.

## E. Customer estimating workflow

Reuses the existing guided-capture pattern (photos → AI observes → human
reviews/corrects → price), extended for multiple areas:

1. Customer selects which services they want (driveway, patio, etc.) —
   mirrors the existing service-preference step.
2. Photos per selected area, reusing the existing upload/compression
   pipeline and `IndustryConfig` photo guidance (new copy: "include a
   reference object if possible — a car, a 12-inch paver, a door — so we
   can judge scale," since pressure washing's biggest evidence gap is scale,
   not framing).
3. AI returns `surfaceMaterial`/`condition`/`approximateSizeTier` per area
   (§D) — never a measurement claimed as fact.
4. **Guided measurement step (new, required)**: for each area, the customer
   either (a) enters a measurement directly (length × width, with common
   presets like "two-car driveway ≈ 600 sq ft" to reduce friction), or (b)
   confirms/adjusts an AI-suggested range derived from `approximateSizeTier`
   — either path sets `measurementSource` accordingly (§G). This step
   cannot be skipped the way, say, an already-correct window count can be
   silently accepted — square footage directly drives price and has no
   AI-observed fallback to silently accept.
5. Review/confirm screen (reuses `AiObservationSummary`'s existing
   uncertain-field visual treatment) → priced via
   `calculatePressureWashingEstimate` → quote.

## F. Business pricing-configuration workflow

Dashboard rate-card screen, structurally parallel to today's
`PricingRulesForm` but per-service-type instead of one flat form: a rate
row per `PressureWashingServiceType` (per-sqft rate, flat-rate toggle +
amount, minimum charge, soft-wash surcharge), a surface-material multiplier
table, a condition multiplier table (shared row styling with the existing
difficulty-multiplier table), and an add-on catalog editor (add/remove
`{ label, price }` rows). `validatePressureWashingRules` already gives this
form itemized, field-specific error messages for free, the same way
`validatePricingRules` does for window cleaning's form today.

## G. Measurement limitations and safeguards

This is the single most important constraint in the whole design, and it's
enforced structurally, not just by instruction:

- **An ordinary photo has no inherent scale.** Without a known reference
  object (a car, a standard paver, a door frame) or a stated customer
  measurement, no model — AI or human — can derive real-world square
  footage from a 2D image with any reliability. This is a property of
  optics, not a model-quality problem a better prompt fixes.
- The AI schema (§D) **structurally cannot** emit a square-footage value at
  all — there is no field for it. It can only emit a coarse relative tier.
  This removes the entire failure class of "the AI stated a number
  confidently and it was wrong" for the one field that matters most to
  price.
- `PressureWashingServiceArea.measurementSource` is a closed two-value enum
  (`"customer-entered" | "customer-confirmed-ai-estimate"`) — there is no
  third value for an unconfirmed AI figure, so that state cannot reach the
  pricing engine even as a bug; it would have to be smuggled in as one of
  the two legitimate values, which is a much easier thing to catch in
  review/tests than an open-ended "confidence" field that's easy to
  silently downgrade and forget to check.
- The UI must visually mark any pre-filled-but-AI-sourced measurement the
  same way `AiObservationSummary` already visually distinguishes uncertain
  fields today (not just differently worded — ADR 0014 already established
  this bar for window cleaning; this carries it forward) and must require
  an explicit affirmative action to accept it, not silent auto-apply (ADR
  0014 also already fixed exactly this failure mode once, for window
  count — don't reintroduce it here).
- Flat-rate pricing (§C) exists specifically as the opt-out for a business
  that would rather not depend on measurement accuracy at all for routine,
  size-insensitive jobs.

## H. Proposed file changes

**Already implemented in this worktree (isolated, additive, database-free,
unit-tested — see commit diff):**

- `packages/types/src/index.ts` — added `PressureWashingServiceType`,
  `WashMethod`, `PressureWashingSurfaceMaterial`,
  `PressureWashingServiceArea`, `PressureWashingCharacteristics`,
  `PressureWashingAddOn`, `PressureWashingServiceRate`,
  `PressureWashingPricingRules`. **Not** added to the `JobCharacteristics`/
  `PricingRules` unions yet (see the file's own comment on why).
- `packages/pricing/src/pressureWashing.ts` —
  `calculatePressureWashingEstimate()`, pure, mirrors
  `windowCleaning.ts`'s structure and sanity-check pattern.
- `packages/pricing/src/validatePressureWashingRules.ts` /
  `validatePressureWashingCharacteristics.ts` — standalone validators,
  mirroring `validatePricingRules.ts`/`validateCharacteristics.ts`. Not
  wired into `validatePricingConfiguration`'s/`validateCharacteristics`'s
  switches yet.
- `packages/pricing/src/__tests__/pressureWashing.test.ts` /
  `validatePressureWashingRules.test.ts` /
  `validatePressureWashingCharacteristics.test.ts` — 24 new tests, all
  passing; all 48 pre-existing tests across `packages/types`,
  `packages/pricing`, `@tallyvis/ai`, and `@tallyvis/config` still pass
  unchanged (72 total in `packages/pricing` alone).
- `packages/pricing/src/index.ts` — three new exports, clearly commented as
  not-yet-wired.

**Future work, gated on owner approval + Phase 5A landing (not done here):**

- `packages/types`: add the two new types to the `JobCharacteristics`/
  `PricingRules` unions (a breaking compile-time change for every
  exhaustive switch — must land together with every switch update below in
  one coordinated change, not incrementally)
- `packages/pricing`: wire the new cases into `calculateEstimate.ts`,
  `validateCharacteristics.ts`; generalize `validatePricingConfiguration.ts`
  off a real switch instead of one hardcoded branch
- `packages/config` (new): cross-cutting industry registry (§B.3)
- `services/ai`: generalized `RawPropertyObservation` union, per-vertical
  `reconcileObservation`, per-vertical Anthropic tool schema/prompt,
  per-vertical mock provider behavior
- `services/api`: `Business.defaultIndustry` widened to a real `Vertical`;
  a real industry-selection step behind onboarding's existing `"industry"`
  stage; `pricing.ts`/`aiAnalysis.ts` generalized off the hardcoded literal
- `apps/app`: vertical-dispatching `JobCharacteristicsFields`/
  `PricingRulesForm`/`CharacteristicsEditor`; a multi-area estimator flow
  (§E); dashboard rate-card UI (§F); `apps/web` marketing pages for the new
  vertical (new landing page(s), `/tools` calculator, sitemap entries —
  pattern-matching the existing window-cleaning marketing pages)

## I. Potential conflicts with Phase 5A

Phase 5A is "production hardening" on the original window-cleaning system
in the primary workspace, working from the same `261357d` base this
worktree started from. Likely overlap, ranked by risk:

- **High — `packages/types/src/index.ts`**: a single large file; any
  hardening change Phase 5A makes to an existing type (e.g. tightening
  `Business`, `Quote`, or `PricingConfiguration`) and this proposal's
  additive appended section will merge cleanly unless Phase 5A happens to
  edit near the same lines — low semantic conflict risk, nonzero textual
  risk given file size.
- **High — `services/api/src/services/aiCostProtection.ts` and related AI
  usage-ledger code**: explicitly out of scope for this worktree (and
  called out in CLAUDE.md as "shared AI usage infrastructure" not to
  touch), but any future per-vertical AI schema change (§B.4) will need to
  coexist with whatever Phase 5A does to cost protection/idempotency —
  worth confirming Phase 5A's final shape before implementing §B.4 rather
  than guessing now.
- **Medium — onboarding (`services/onboarding.ts`,
  `apps/app/src/components/dashboard/OnboardingWizard.tsx`)**: Phase 5A is
  production-hardening a system whose Phase 4 just shipped this exact
  wizard; this proposal's future "real industry selector behind the
  existing `industry` stage" work (§B.5) directly touches the same files
  Phase 5A may be hardening concurrently. Recommend sequencing: this
  proposal's onboarding work starts only after Phase 5A's onboarding
  changes (if any) land.
- **Medium — `packages/pricing/src/index.ts`,
  `validatePricingConfiguration.ts`, `calculateEstimate.ts`**: small files,
  low textual conflict risk, but if Phase 5A changes
  `calculateEstimate`'s signature or error-handling shape, the future
  pressure-washing case (§B.2) needs to match whatever that becomes.
- **Low — `services/ai` package**: Phase 5A is "production hardening,"
  most plausibly cost/reliability/logging, not a schema rewrite — but
  `providers/anthropic.ts`'s prompt/schema is exactly the kind of thing a
  hardening pass might also touch (e.g. retry/timeout behavior). Confirm
  before starting §B.4.
- **Low — `apps/web` marketing pages**: no plausible content overlap
  (Phase 5A is backend hardening; new pressure-washing marketing pages are
  new files), but `sitemap.ts`/`Footer.tsx`/`tools/page.tsx` are each a
  single shared file every new marketing page touches once.

**Recommendation:** keep this proposal's future integration work (§B items
2–6) paused until Phase 5A is merged to `main` and its ADR is published, then
rebase this worktree's isolated additions onto that and proceed. The
isolated work already done (§H, "already implemented") has effectively zero
conflict surface — new files plus two small additive diffs.

## J. Testing strategy

- **Pure unit tests only in this phase** — no database, no HTTP, no AI
  provider calls, matching the constraint this worktree operates under.
  `calculatePressureWashingEstimate`/`validatePressureWashingCharacteristics`/
  `validatePressureWashingRules` are fully covered the same way their
  window-cleaning counterparts are (see `packages/pricing/src/__tests__/`).
- Once integrated (future phase), extend the pattern each existing layer
  already uses for window cleaning:
  - `packages/pricing`: add pressure-washing cases to
    `calculateEstimate.test.ts`'s "canonical entry point matches direct
    call" and "vertical mismatch throws" tests.
  - `services/ai`: a synthetic scenario suite mirroring
    `__tests__/scenarios.test.ts` (mocked, not live-photo, exactly as ADR
    0014 did for window cleaning) once a real pressure-washing AI schema
    exists.
  - `services/api`: multi-tenant/authorization tests
    (`multiTenancy.test.ts`'s pattern) extended to a second industry's
    pricing configuration, once `defaultIndustry` is real.
  - No `apps/app` test suite exists today for either vertical (per
    CLAUDE.md) — consistent with that, no new one is proposed here; manual
    verification in a dev server remains the plan for UI work, as it is for
    window cleaning.

## K. Decisions requiring owner approval

1. **Service-type list** — confirm `driveway | sidewalk | patio | pool-deck | house-exterior`
   is the full v1 set (gutter cleaning excluded per brief; also excluded:
   roofs, fences, decks as separate top-level types — fence/deck washing
   could instead be offered as `surfaceMaterial` variants of an existing
   type, or added as new service types later).
2. **Add-on catalog** — generic business-defined `{label, price}` add-ons
   (as implemented) vs. a fixed enumerated add-on list (sealing, rust
   treatment, etc.) the way window cleaning's screens/tracks/hard-water are
   fixed fields rather than a generic list.
3. **Measurement UX** — guided manual entry with presets (as proposed in
   §E) vs. a simpler "pick a size tier" selector that skips square-footage
   entirely and prices off `flatRate`/tiers only (less precise, much less
   friction for the customer — may suit this vertical better than window
   cleaning's exact-count model).
4. **Sequencing relative to Phase 5A** — confirm the recommendation in §I to
   pause all integration work (not the isolated pricing engine, which is
   done) until Phase 5A merges.
5. **`packages/config` registry scope** (§B.3) — whether to build the
   cross-cutting registry now (more upfront work, pays off if a third
   vertical is likely soon) or defer it and wire pressure washing directly
   alongside window cleaning the same ad hoc way window cleaning itself was
   built (less upfront work, more rework if a third vertical arrives soon
   after).
6. **AI schema approach for `approximateSizeTier`** (§D) — three tiers
   (small/medium/large) as proposed, vs. no AI size signal at all for v1
   (simpler, and arguably more honest given how weak photo-based size
   signal really is without a reference object).
