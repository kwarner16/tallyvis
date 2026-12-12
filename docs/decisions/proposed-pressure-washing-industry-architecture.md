# PROPOSED — Pressure washing as TallyVis's second industry

**Status:** Architecture and isolated implementation **approved by the
owner**, subject to the product decisions recorded in "Revision 2" below.
Still not an accepted ADR and still deliberately unnumbered: this was
authored in an isolated worktree (`tallyvis-pressure-washing`, branch
`feature/v2-pressure-washing`) in parallel with another agent's Phase 5A
production-hardening work in the primary workspace, and ADR numbers are
assigned sequentially off `main`. Renumber and re-file under
`docs/decisions/00NN-...md` once Phase 5A has landed and this is actually
integrated into shared application code.

**Scope note:** this document (and its companion,
`proposed-pressure-washing-pricing-specification.md`) covers architecture
and an isolated, database-free pricing-engine implementation only. No
shared application code (apps, services/api, services/ai) has been
modified. Gutter cleaning, roof cleaning, commercial buildings, and
specialized restoration services are explicitly excluded.

**Revision 2 (owner decisions applied):**

1. **Service categories** — approved list is driveways, sidewalks/
   walkways, patios, pool decks, house exteriors, **and fences** (added in
   this revision). Roof cleaning, gutter cleaning, commercial buildings,
   and specialized restoration are explicitly deferred, not merely
   unimplemented.
2. **Cleaning method** — pressure vs. soft wash is a business-configured
   default per service type (`PressureWashingServiceRate.defaultWashMethod`),
   never a choice presented to the customer. See §C.
3. **Add-on catalog** — fully generic (`{id, label, price, enabled,
   applicableServiceTypes}`), with a non-binding, priceless list of starter
   suggestions (`PRESSURE_WASHING_STARTER_ADD_ON_SUGGESTIONS`) a business
   may use as a template — never auto-applied, never a default rule. See §C.
4. **Measurement/estimating methods** — three complementary paths are now
   modeled as a single discriminated union,
   `PressureWashingSizingInput` (`"measured"` vs. `"size-category"`), so a
   customer with no idea of their driveway's dimensions can still get a
   price from a business that's configured size-category flat pricing. See
   §C/§D/§G.
5. **AI schema** — revised so the AI can never emit an exact square-footage
   value, only a coarse size-category suggestion (or "insufficient
   evidence"), and so every AI-sourced field is explicitly separated from
   confirmed pricing inputs. See §D.
6. **Modular industry registry** — long-term shape documented in §B;
   integration remains deferred until Phase 5A stabilizes (owner directive,
   §I).

Everything below reflects Revision 2. See
`proposed-pressure-washing-pricing-specification.md` for the exact
calculation order of operations, example pricing configurations, and
worked customer-estimate scenarios.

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
sidewalk, patio, pool deck, house exterior, fence), because real
pressure-washing jobs are routinely multi-service ("drive, walk, and patio
together") in a way window cleaning's single characteristics-per-job model
doesn't need to handle. Per service area:

- `serviceType`: `driveway | sidewalk | patio | pool-deck | house-exterior | fence`
- `surfaceMaterial`: concrete, pavers, natural stone, brick, asphalt,
  wood/composite decking, vinyl/fiber-cement/stucco/brick siding,
  chain-link, metal, other
- `washMethod`: `pressure | soft` — soft washing (low pressure + chemical)
  is the correct method for siding/stucco/fencing and is modeled per-area,
  not as a job-wide flag, since a job commonly mixes a pressure-washed
  driveway with a soft-washed house exterior. **Owner decision:** the
  customer is never asked to choose between the two — a business
  configures `defaultWashMethod` per service type
  (`PressureWashingServiceRate.defaultWashMethod`), and a future estimator
  UI sets each area's `washMethod` from that default automatically. The
  pricing engine itself still takes `washMethod` as an explicit, required
  field (so the math never needs to consult configuration it wasn't
  already given), but nothing customer-facing presents it as a decision.
- `condition`: reuses the existing `good | fair | poor` scale (visible
  staining/algae/mold severity) rather than inventing a parallel one
- `accessibility`: reuses the existing `easy | moderate | difficult` scale
- `sizing`: a `PressureWashingSizingInput` — see below, replaces the first
  revision's plain `squareFootage` + `measurementSource` fields
- `selectedAddOnIds`: per-area add-ons (e.g. rust-stain treatment)

### Three complementary sizing workflows (owner decision)

A single confirmed-pricing-input field can't just be "a number" anymore —
the owner approved three complementary ways an estimate's size gets
determined, and required that a confirmed size **category** and a
confirmed physical **measurement** be represented as distinct pricing
inputs, never conflated. `PressureWashingSizingInput` is a discriminated
union with exactly two variants:

```ts
type PressureWashingSizingInput =
  | { method: "measured"; squareFootage: number; measurementSource: "customer-entered" }
  | { method: "size-category"; sizeCategoryId: string; categorySource: "customer-selected" | "customer-confirmed-ai-suggestion" };
```

- **(A) Customer-entered/confirmed physical measurement** — `"measured"`.
  The customer (or the business, during manual estimation) enters an exact
  square footage.
- **(B) Business-defined size categories with flat-rate pricing** —
  `"size-category"`. A business configures named tiers per service type
  (e.g. "Small driveway (1-2 cars)" → $120, "Large (3+ cars)" → $220, or
  just one tier, "Standard," for a business that wants one flat price
  regardless of size). A customer who has no idea of their driveway's
  dimensions picks a tier instead of measuring anything — this is what
  makes "a customer who does not know physical dimensions must still be
  able to obtain an estimate" true, structurally, not just as a UX
  aspiration.
- **(C) AI-assisted visual classification, then customer confirmation** —
  also flows into `"size-category"`, via `categorySource:
  "customer-confirmed-ai-suggestion"`. See §D for why the AI side of this
  can only ever suggest a coarse category, never a number.

There is deliberately no third variant for an unconfirmed AI estimate, and
no "flat rate" mechanism separate from size categories — a business that
wants a single flat price per service type just configures one category.
This collapses what might otherwise be three overlapping pricing
mechanisms (per-sqft, flat-rate, size-tiers) into two, per the owner's
general guidance to avoid duplicating mechanisms that already do the same
job.

### Pricing rules

- A rate per service type offers **per-square-foot pricing** (for
  `"measured"` areas) and/or **a list of size categories with flat prices**
  (for `"size-category"` areas) — at least one must be configured; a
  service type can support both simultaneously.
- **Minimum service charge** per service type, applied before a job-wide
  **minimum job price** floor (mirrors window cleaning's own minimum-job
  pattern).
- **Surface material multipliers** and **condition multipliers**, applied
  multiplicatively alongside the existing accessibility multiplier — to
  both measured and size-category base prices identically (§ pricing spec).
- **Soft-wash surcharge** per service type, added flat (never multiplied).
- **Add-on services** — a fully generic catalog
  (`{id, label, price, enabled, applicableServiceTypes}`) rather than
  hardcoded add-on types, so a business can define its own (sealing, rust
  treatment, algae treatment, etc.) without a schema change. `enabled` lets
  a business retire an add-on without deleting it (and without breaking a
  historical quote that referenced it); `applicableServiceTypes` is
  required and non-empty, so an add-on must explicitly opt in to the
  service types it can attach to. A non-binding, priceless starter list
  (`PRESSURE_WASHING_STARTER_ADD_ON_SUGGESTIONS` — oil stain treatment,
  rust removal, algae treatment, pre-treatment, post-treatment, furniture
  relocation) exists only as onboarding-template copy; it is never
  instantiated as a rule and carries no price, per the owner's explicit
  "do not hardcode default example prices as mandatory pricing rules."
  Duplicate add-on selections within one area are deduped, never charged
  twice.
- **Multi-service estimates** — the core structural feature, not an
  afterthought.
- **Travel fee**, same as window cleaning.

See `packages/pricing/src/pressureWashing.ts` for the full calculation
(including the explicit, documented order of operations) and
`proposed-pressure-washing-pricing-specification.md` for example
configurations and worked customer scenarios.

## D. Proposed AI analysis schema

Mirrors `services/ai`'s existing `RawPropertyObservation` shape
(`ObservedValue<T>` + `EvidenceAssessment`) rather than inventing a new
uncertainty model, revised per the owner's explicit AI-analysis decisions:

```ts
interface RawPressureWashingObservation {
  vertical: "pressure-washing";
  detectedAreas: {
    serviceType: ObservedValue<PressureWashingServiceType>;
    surfaceMaterial: ObservedValue<PressureWashingSurfaceMaterial>;
    condition: ObservedValue<ConditionLevel>;
    /** Visible staining/algae/mold/rust — surfaced separately from the coarser `condition` tier so a customer sees *why*, not just a tier. */
    visibleStainsOrBuildup: ObservedValue<string[]>;
    /** e.g. "narrow side-yard gate," "steep grade," "no water access point." */
    accessibilityConcerns: ObservedValue<string[]>;
    /**
     * Deliberately NOT squareFootage, and never a bare "observed" value —
     * an ordinary photo has no reliable scale reference, so the model may
     * only ever classify a RELATIVE size tier, with "unknown" a fully
     * legitimate, expected answer, not a degraded one. See §G.
     */
    approximateSizeCategory: ObservedValue<"small" | "medium" | "large">;
  }[];
  overallConfidence: ConfidenceLevel;
  warnings: string[];
  evidence: EvidenceAssessment; // reused as-is
}
```

Owner requirements this satisfies directly:

- The AI may suggest surface type, surface material, visible condition,
  visible stains/buildup, potential accessibility concerns, and an
  optional coarse size category — and nothing else. It never computes or
  suggests a price.
- `approximateSizeCategory`'s `ObservedValue` **must** support `"unknown"`
  — there is no numeric field for the model to fall back to instead, so
  "insufficient evidence" is a normal, structurally-supported outcome, not
  a failure mode the schema fights against.
- **No exact square footage is ever inferred from ordinary photographs** —
  there is no field for it, in any status. This is the critical departure
  from the window-cleaning schema: giving the model a numeric field it can
  mark `"observed"` invites exactly the failure mode ADR 0023
  (guided-capture evidence confidence) already had to defend against for
  window counts, and square-footage estimation from an uncalibrated photo
  is strictly less reliable than counting discrete windows.
- Every field here stays in `RawPressureWashingObservation` — a type that,
  by design (mirroring `RawPropertyObservation` today), never reaches
  `packages/pricing`. Only a human-reviewed `PressureWashingServiceArea`
  (built from this plus a human confirmation step) can. "AI findings must
  remain separate from confirmed pricing inputs" is enforced by this
  package boundary, not by convention.
- **Materially price-affecting uncertainty requires confirmation or manual
  review** — a future reconciliation step (mirroring `reconcile.ts`'s
  existing "defaulted + flagged note" pattern) must not silently default an
  uncertain `condition` or `approximateSizeCategory` to a cheap-looking
  value; this is flagged as an open design question for that future phase,
  not resolved here (see §K).

## E. Customer estimating workflow

Reuses the existing guided-capture pattern (photos → AI observes → human
reviews/corrects → price), extended for multiple areas and the new
three-workflow sizing model:

1. Customer selects which services they want (driveway, patio, fence,
   etc.) — mirrors the existing service-preference step.
2. Photos per selected area, reusing the existing upload/compression
   pipeline and `IndustryConfig` photo guidance (new copy: "include a
   reference object if possible — a car, a 12-inch paver, a door — so we
   can judge scale," since pressure washing's biggest evidence gap is
   scale, not framing).
3. AI returns `surfaceMaterial`/`condition`/visible stains/accessibility
   concerns/`approximateSizeCategory` per area (§D) — never a measurement
   claimed as fact, and "unknown" whenever evidence doesn't support a
   classification.
4. **Sizing step (new, required)** — presented differently depending on
   what the business has configured for that service type:
   - If the business offers size-category pricing: the customer picks a
     tier (pre-highlighted with the AI's suggestion, if any, visually
     marked exactly like an uncertain AI field is marked today — never
     silently pre-applied) → `sizing = { method: "size-category",
     sizeCategoryId, categorySource }`.
   - If the business offers measured pricing: the customer enters a real
     measurement → `sizing = { method: "measured", squareFootage,
     measurementSource: "customer-entered" }`.
   - If a business offers both, the customer picks whichever they're able
     to do — this is exactly what lets a customer who doesn't know their
     driveway's dimensions still get a price, as long as the business
     configured at least a size-category option.
5. Review/confirm screen (reuses `AiObservationSummary`'s existing
   uncertain-field visual treatment) → priced via
   `calculatePressureWashingEstimate` → quote.

## F. Business pricing-configuration workflow

Dashboard rate-card screen, structurally parallel to today's
`PricingRulesForm` but per-service-type instead of one flat form:

- A rate row per `PressureWashingServiceType` (optional per-sqft rate,
  minimum charge, default wash method, soft-wash surcharge).
- A size-category editor per service type (add/remove/reorder
  `{label, price}` tiers) — a business that wants only flat pricing for a
  service type configures exactly one tier here and skips the per-sqft
  rate entirely.
- A surface-material multiplier table and a condition multiplier table
  (shared row styling with the existing difficulty-multiplier table).
- An add-on catalog editor: add/remove/enable/disable entries, each with
  its own label, price, and applicable-service-type checklist. A "start
  from suggestions" action offers
  `PRESSURE_WASHING_STARTER_ADD_ON_SUGGESTIONS`' labels/descriptions as
  one-click templates the business must still price and enable itself —
  nothing pre-fills a price.

`validatePressureWashingRules` already gives this form itemized,
field-specific error messages for free, the same way `validatePricingRules`
does for window cleaning's form today.

## G. Measurement limitations and safeguards

This is the single most important constraint in the whole design, and it's
enforced structurally, not just by instruction:

- **An ordinary photo has no inherent scale.** Without a known reference
  object (a car, a standard paver, a door frame) or a stated customer
  measurement, no model — AI or human — can derive real-world square
  footage from a 2D image with any reliability. This is a property of
  optics, not a model-quality problem a better prompt fixes.
- The AI schema (§D) **structurally cannot** emit a square-footage value at
  all — there is no field for it, in any status. It can only emit a coarse
  category, and `"unknown"` is a first-class, fully legitimate answer, not
  a degraded fallback. This removes the entire failure class of "the AI
  stated a number confidently and it was wrong" for the one field that
  matters most to price.
- `PressureWashingSizingInput` is a closed, two-variant discriminated union
  (`"measured"` vs. `"size-category"`), each with its own closed
  provenance enum (`measurementSource: "customer-entered"` only;
  `categorySource: "customer-selected" | "customer-confirmed-ai-suggestion"`).
  There is no variant and no provenance value for an unconfirmed AI figure
  of any kind — that state cannot reach the pricing engine even as a bug;
  it would have to be smuggled in as one of the legitimate values, which is
  a much easier thing to catch in review/tests than an open-ended
  "confidence" field that's easy to silently downgrade and forget to check.
  This also directly satisfies the owner's requirement that a confirmed
  size category and a confirmed physical measurement be represented as
  distinct pricing inputs — they are two different variants of the same
  union, never interchangeable or coercible into each other.
- The UI must visually mark any pre-filled-but-AI-sourced size category the
  same way `AiObservationSummary` already visually distinguishes uncertain
  fields today (not just differently worded — ADR 0014 already established
  this bar for window cleaning; this carries it forward) and must require
  an explicit affirmative action to accept it, not silent auto-apply (ADR
  0014 also already fixed exactly this failure mode once, for window
  count — don't reintroduce it here).
- Size-category pricing (§C) exists specifically as the path for a customer
  who doesn't know and can't easily find their service area's physical
  dimensions — the owner's explicit requirement that such a customer must
  still be able to get a price, as long as the business has configured at
  least one category for that service type.

## H. Proposed file changes

**Already implemented in this worktree (isolated, additive, database-free,
unit-tested — see commit history):**

- `packages/types/src/index.ts` — `PressureWashingServiceType` (including
  `fence`), `WashMethod`, `PressureWashingSurfaceMaterial`,
  `PressureWashingSizeCategory`, `PressureWashingSizingInput`,
  `PressureWashingServiceArea`, `PressureWashingCharacteristics`,
  `PressureWashingAddOn`, `PRESSURE_WASHING_STARTER_ADD_ON_SUGGESTIONS`,
  `PressureWashingServiceRate`, `PressureWashingPricingRules`. **Not** added
  to the `JobCharacteristics`/`PricingRules` unions yet (see the file's own
  comment on why).
- `packages/pricing/src/pressureWashing.ts` —
  `calculatePressureWashingEstimate()`, pure, with an explicit documented
  order-of-operations comment and the sizing/add-on/wash-method rules from
  Revision 2.
- `packages/pricing/src/validatePressureWashingRules.ts` /
  `validatePressureWashingCharacteristics.ts` — standalone validators,
  mirroring `validatePricingRules.ts`/`validateCharacteristics.ts`. Not
  wired into `validatePricingConfiguration`'s/`validateCharacteristics`'s
  switches yet.
- `packages/pricing/src/__tests__/pressureWashing.test.ts` /
  `validatePressureWashingRules.test.ts` /
  `validatePressureWashingCharacteristics.test.ts` — see the pricing
  specification doc's "Exact unit test results" section for the full,
  current count and output.
- `packages/pricing/src/index.ts` — three new exports, clearly commented as
  not-yet-wired.
- `docs/decisions/proposed-pressure-washing-pricing-specification.md` (new)
  — order of operations, example configurations, worked customer scenarios.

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

**Resolved by the owner (Revision 2):** service-type list (now includes
fence; roofs/gutters/commercial/restoration deferred), add-on catalog shape
(generic, not fixed-enum), measurement UX (all three workflows, not a
single choice), Phase 5A sequencing (integration paused until it lands),
and the AI size-signal question (coarse category with a required "unknown"
state, as proposed). See this document's Revision 2 header for the exact
decisions as given.

**Resolved by the owner (post-review, ahead of integration):**

1. **`packages/config` registry scope** — defer. The shared industry
   registry is not built now; it waits for Phase 5A to stabilize, same as
   every other integration item in §H's "Future work" list.
2. **Uncertain, materially-price-affecting AI findings** — must require
   customer confirmation or manual review before an estimate is finalized.
   This resolves the "default-with-note vs. hard block" question in favor
   of the latter: a future reconciliation step may NOT silently default an
   uncertain `condition`/`approximateSizeCategory` the way
   `reconcileObservation()` defaults an uncertain window-cleaning field
   today — it must block finalization until a human confirms, not just
   flag a note for later review. This is a real divergence from the
   window-cleaning precedent, not an extension of it, and should be called
   out as such whenever `services/ai`'s future
   `RawPressureWashingObservation`/reconciliation layer is actually built
   (still out of scope for this phase — `packages/pricing` never sees
   unconfirmed AI data in the first place, so there is nothing to change
   here; this decision governs the future AI-side reconciliation step).
3. **Size-category vs. measured pricing default** — when both are
   configured, default to the simpler size-category workflow, with the
   customer able to switch to entering an exact measurement. Lower-friction
   path first; precision available on request. Applies to the future
   estimator UI (§E) — nothing to change in the pure pricing engine, which
   already treats both as first-class, equally-weighted inputs.
4. **Surface-material naming debt** — confirmed as a real inconsistency
   (`wood-decking` describing a fence board reads oddly). Owner decision:
   correct it **during integration**, before `PressureWashingSurfaceMaterial`
   becomes a persisted public schema contract (a database column, a stored
   `PricingConfiguration.rules` JSON blob, an AI tool-use schema) — not
   now, while it's still an isolated, unpersisted, easily-renamed type. Not
   changed in this pass; tracked here so integration doesn't ship the
   awkward names by default.

## L. Integration requirements checklist (binding for the future integration phase)

Consolidated by explicit owner directive after the adversarial review, so
the integration phase has one authoritative list rather than scattered
mentions across this doc and the pricing specification. **None of these
are done yet** — this phase remains isolated, pure, and database-free;
nothing here is to be started before Phase 5A completes and the owner
gives explicit integration approval.

1. **Monetary rounding, consistently across both industries, with
   regression tests.** The adversarial review fixed pressure washing's own
   rounding gaps (the unrounded travel-fee line item) but left `money.ts`'s
   shared `roundMoney` — and its classic JS `x.xx5` float-rounding edge
   case — untouched and unverified as "consistent" across window cleaning
   and pressure washing. Integration must examine whether both verticals'
   line items round identically under the same inputs and add regression
   tests for any gap found, not just assume parity because both call the
   same `roundMoney`.
2. **Reasonable service-area, add-on, quantity, and request-size limits.**
   Flagged as a disclosed limitation in the adversarial review: neither
   `characteristics.serviceAreas.length` nor `selectedAddOnIds.length` nor
   any per-request payload size is bounded anywhere today (the pure engine
   mirrors window cleaning's own lack of array-size limits, which was
   never a problem there because window cleaning has no arrays in its
   characteristics at all). Integration must pick and enforce real limits
   — at minimum where a request actually crosses a trust boundary
   (`services/api`), and arguably in `validatePressureWashingCharacteristics`
   /`validatePressureWashingRules` too.
3. **Default to the size-category-first customer experience** when a
   service type has both sizing workflows configured, with an explicit
   switch to measured entry available. Owner decision from the prior
   review response (§K item 3) — an estimator-UI requirement; nothing in
   the pure pricing engine needs to change for this, since it already
   treats both sizing methods as equally-weighted inputs.
4. **Require customer confirmation of uncertain, price-material AI
   observations** before an estimate is finalized — not a silent
   conservative default (§K item 2). This governs the future
   `services/ai` reconciliation layer for pressure washing specifically;
   it is a real divergence from window cleaning's own
   `reconcileObservation()` precedent (which does default-and-note today),
   not an extension of it, and must be implemented as such rather than
   copied from that precedent.
5. **Correct the surface-material naming inconsistency**
   (`wood-decking`/`composite-decking`/`vinyl-siding` reused for fences) —
   before `PressureWashingSurfaceMaterial` is persisted anywhere (database
   column, stored `PricingConfiguration.rules`, AI tool-use schema). This
   is the one item that touches the already-isolated type definitions
   themselves; do it first, before anything persists the current names.
6. **Establish a centralized industry registry** that supports future
   industries without duplicating core platform functionality — §B.3's
   `packages/config` `INDUSTRIES: Record<Vertical, IndustryDefinition>`
   design, replacing `apps/app`'s client-only `industry-config.ts`. Must
   cover what §B.6's "long-term objective" already enumerates (identifier,
   service categories, characteristics schema, pricing configuration
   schema, pricing engine, validation, AI observation schema, AI prompt,
   observation reconciliation, customer questions, manual estimating
   workflow, estimator copy, default configuration) while leaving
   authentication, subscriptions, AI provider access, usage accounting,
   customer management, quotes, onboarding, publishing, and billing as
   shared infrastructure the registry does not reimplement per-industry.
7. **Preserve existing window-cleaning behavior.** The standing constraint
   across every phase of this work so far (verified at every step via
   `git diff` against the Phase 4 base showing zero changes outside
   pressure-washing-specific files, and the full existing window-cleaning
   test suite passing unchanged) — must remain true through and after
   integration, when pressure washing's types finally do join the
   `JobCharacteristics`/`PricingRules` unions and every switch that depends
   on them. The exhaustiveness-check nature of those switches means this
   is substantially self-enforcing at compile time, but the full
   window-cleaning test suite passing unchanged remains the actual
   verification, not just a successful build.
