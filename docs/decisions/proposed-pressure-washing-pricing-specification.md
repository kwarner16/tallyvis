# PROPOSED — Pressure washing pricing calculation specification

**Status:** Companion to `proposed-pressure-washing-industry-architecture.md`
(Revision 2). Documents the exact, implemented behavior of
`calculatePressureWashingEstimate()` in `packages/pricing/src/pressureWashing.ts`
— isolated, pure, database-free, not wired into any shared entry point yet.

## 1. Order of operations

Per service area, in this exact order:

1. **Base price** — from the area's confirmed `sizing` input:
   - `sizing.method === "measured"`: `squareFootage * pricePerSquareFoot`
   - `sizing.method === "size-category"`: the matching size category's flat `price`
2. Multiply by `surfaceMaterialMultipliers[surfaceMaterial]`
3. Multiply by `conditionMultipliers[condition]`
4. Multiply by `difficultyMultipliers[accessibility]`
5. Floor at the service type's `minimumCharge`
6. Add `softWashSurcharge` — a flat add, **not** multiplied by anything in
   steps 2-4 — only when `washMethod === "soft"`
7. Add each selected add-on's `price` — flat add; the same add-on id
   selected more than once for one area is charged **exactly once**
8. Round to the nearest cent — this becomes the area's line-item amount(s)

Then, across the whole job:

9. Sum every area's line-item amounts from step 8
10. Add the job-wide `travelFee` once (not per area)
11. Round to the nearest cent — the `subtotal`
12. Floor the subtotal at `minimumJobPrice` (job-wide, applied after travel)
13. Round to the nearest cent — the final `total`

**Rounding discipline:** every dollar amount that becomes its own line item
is rounded via `roundMoney` (round-half-to-nearest-cent) *before* being
added to any running total — a displayed line item always equals exactly
what was added to the total, never a rounded display of an un-rounded
internal number. This mirrors `calculateWindowCleaningEstimate`'s existing
discipline.

**Determinism:** the function reads no ambient state (no clock, no
randomness, no I/O) — identical `characteristics`/`rules` input always
produces identical output, and neither input is ever mutated (verified by
test — see §4).

## 2. Example pricing configurations

### 2a. "Simple flat-rate shop" — a business that doesn't want to measure anything

A one-person driveway/sidewalk/patio operation that prices entirely by
eyeballed size tiers — no per-square-foot rates configured at all.

```json
{
  "vertical": "pressure-washing",
  "serviceRates": [
    { "serviceType": "driveway", "sizeCategories": [
        { "id": "small", "label": "1-2 car driveway", "price": 125 },
        { "id": "large", "label": "3+ car driveway", "price": 200 }
      ], "minimumCharge": 100, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "sidewalk", "sizeCategories": [
        { "id": "standard", "label": "Standard walkway", "price": 60 }
      ], "minimumCharge": 50, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "patio", "sizeCategories": [
        { "id": "standard", "label": "Standard patio", "price": 110 }
      ], "minimumCharge": 90, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "pool-deck", "sizeCategories": [
        { "id": "standard", "label": "Standard pool deck", "price": 150 }
      ], "minimumCharge": 120, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "house-exterior", "sizeCategories": [
        { "id": "small", "label": "1-story home", "price": 250 },
        { "id": "large", "label": "2+ story home", "price": 400 }
      ], "minimumCharge": 200, "defaultWashMethod": "soft", "softWashSurcharge": 0 },
    { "serviceType": "fence", "sizeCategories": [
        { "id": "standard", "label": "Standard fence line", "price": 90 }
      ], "minimumCharge": 75, "defaultWashMethod": "soft", "softWashSurcharge": 0 }
  ],
  "surfaceMaterialMultipliers": { "concrete": 1, "pavers": 1.2, "natural-stone": 1.3, "brick": 1.15, "asphalt": 1, "wood-decking": 1.1, "composite-decking": 1, "vinyl-siding": 1, "fiber-cement-siding": 1.1, "stucco": 1.2, "brick-siding": 1.15, "chain-link": 1, "metal": 1.1, "other": 1 },
  "conditionMultipliers": { "good": 1, "fair": 1.15, "poor": 1.35 },
  "difficultyMultipliers": { "easy": 1, "moderate": 1.15, "difficult": 1.35 },
  "addOns": [
    { "id": "algae-treatment", "label": "Algae treatment", "price": 35, "enabled": true, "applicableServiceTypes": ["house-exterior", "fence", "pool-deck"] }
  ],
  "minimumJobPrice": 150,
  "travelFee": 20
}
```

Note: because `softWashSurcharge` is `0` throughout, this business has
simply folded the soft-wash cost into its house-exterior/fence size-category
prices directly — a legitimate choice the engine doesn't prevent.

### 2b. "Precision measurement shop" — prices everything per square foot

A larger operation with a laser measure that prices every job exactly,
offers no size-category shortcut, and charges a soft-wash surcharge
explicitly rather than folding it into a flat price.

```json
{
  "vertical": "pressure-washing",
  "serviceRates": [
    { "serviceType": "driveway", "pricePerSquareFoot": 0.22, "sizeCategories": [], "minimumCharge": 110, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "sidewalk", "pricePerSquareFoot": 0.16, "sizeCategories": [], "minimumCharge": 65, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "patio", "pricePerSquareFoot": 0.28, "sizeCategories": [], "minimumCharge": 100, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "pool-deck", "pricePerSquareFoot": 0.32, "sizeCategories": [], "minimumCharge": 130, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "house-exterior", "pricePerSquareFoot": 0.20, "sizeCategories": [], "minimumCharge": 225, "defaultWashMethod": "soft", "softWashSurcharge": 85 },
    { "serviceType": "fence", "pricePerSquareFoot": 0.12, "sizeCategories": [], "minimumCharge": 80, "defaultWashMethod": "soft", "softWashSurcharge": 45 }
  ],
  "surfaceMaterialMultipliers": { "concrete": 1, "pavers": 1.25, "natural-stone": 1.35, "brick": 1.2, "asphalt": 1, "wood-decking": 1.15, "composite-decking": 1.05, "vinyl-siding": 1, "fiber-cement-siding": 1.15, "stucco": 1.25, "brick-siding": 1.2, "chain-link": 0.95, "metal": 1.1, "other": 1 },
  "conditionMultipliers": { "good": 1, "fair": 1.2, "poor": 1.45 },
  "difficultyMultipliers": { "easy": 1, "moderate": 1.2, "difficult": 1.4 },
  "addOns": [
    { "id": "oil-stain-treatment", "label": "Oil stain treatment", "price": 45, "enabled": true, "applicableServiceTypes": ["driveway"] },
    { "id": "rust-removal", "label": "Rust removal", "price": 50, "enabled": true, "applicableServiceTypes": ["driveway", "patio", "pool-deck"] },
    { "id": "pre-treatment", "label": "Pre-treatment soak", "price": 30, "enabled": true, "applicableServiceTypes": ["driveway", "sidewalk", "patio", "pool-deck", "house-exterior", "fence"] }
  ],
  "minimumJobPrice": 175,
  "travelFee": 30
}
```

### 2c. "Mixed/hybrid shop" — offers both, per service type

The most realistic shape for most real businesses: measured pricing for
services where exact area really drives cost, size categories for a
service where customers rarely know the number (fences are usually quoted
by gate-to-gate "run," which homeowners can't estimate).

```json
{
  "vertical": "pressure-washing",
  "serviceRates": [
    { "serviceType": "driveway", "pricePerSquareFoot": 0.2, "sizeCategories": [
        { "id": "small", "label": "1-2 cars (~400 sq ft)", "price": 110 },
        { "id": "large", "label": "3+ cars (~900 sq ft)", "price": 210 }
      ], "minimumCharge": 100, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "sidewalk", "pricePerSquareFoot": 0.15, "sizeCategories": [], "minimumCharge": 60, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "patio", "pricePerSquareFoot": 0.25, "sizeCategories": [], "minimumCharge": 100, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "pool-deck", "pricePerSquareFoot": 0.3, "sizeCategories": [], "minimumCharge": 120, "defaultWashMethod": "pressure", "softWashSurcharge": 0 },
    { "serviceType": "house-exterior", "pricePerSquareFoot": 0.18, "sizeCategories": [], "minimumCharge": 200, "defaultWashMethod": "soft", "softWashSurcharge": 75 },
    { "serviceType": "fence", "sizeCategories": [
        { "id": "short", "label": "Short run (under 100 ft)", "price": 70 },
        { "id": "long", "label": "Long run (100+ ft)", "price": 140 }
      ], "minimumCharge": 65, "defaultWashMethod": "soft", "softWashSurcharge": 40 }
  ],
  "surfaceMaterialMultipliers": { "concrete": 1, "pavers": 1.2, "natural-stone": 1.3, "brick": 1.15, "asphalt": 1, "wood-decking": 1.1, "composite-decking": 1, "vinyl-siding": 1, "fiber-cement-siding": 1.1, "stucco": 1.2, "brick-siding": 1.15, "chain-link": 1, "metal": 1.1, "other": 1 },
  "conditionMultipliers": { "good": 1, "fair": 1.15, "poor": 1.35 },
  "difficultyMultipliers": { "easy": 1, "moderate": 1.15, "difficult": 1.35 },
  "addOns": [
    { "id": "rust-removal", "label": "Rust removal", "price": 40, "enabled": true, "applicableServiceTypes": ["driveway", "patio", "pool-deck"] },
    { "id": "furniture-relocation", "label": "Furniture relocation", "price": 25, "enabled": true, "applicableServiceTypes": ["patio", "pool-deck"] },
    { "id": "algae-treatment", "label": "Algae treatment", "price": 35, "enabled": false, "applicableServiceTypes": ["house-exterior", "fence"] }
  ],
  "minimumJobPrice": 150,
  "travelFee": 25
}
```

(`algae-treatment` is `enabled: false` here — configured but currently
retired; selecting it would be a validation/runtime error, exactly the
"disabled add-on" safeguard described in the architecture doc.)

## 3. Representative customer estimate scenarios

All scenarios below use configuration **2c** ("mixed/hybrid shop") unless
noted, and are verified by `packages/pricing/src/__tests__/pressureWashing.test.ts`.

### Scenario 1 — straightforward measured driveway

Customer measured their driveway at 600 sq ft, concrete, good condition, easy access, pressure washed.

| Step | Amount |
|---|---|
| Base: 600 × $0.20 | $120.00 |
| × material (concrete, 1.0) × condition (good, 1.0) × access (easy, 1.0) | $120.00 |
| Floor at driveway minimum ($100) | $120.00 (no change) |
| + travel fee | $25.00 |
| Subtotal | $145.00 |
| Floor at job minimum ($150) | **$150.00** |

### Scenario 2 — customer doesn't know their driveway's size

Same driveway, but the customer has no idea of the square footage — they pick "3+ cars" from the business's configured size categories instead.

| Step | Amount |
|---|---|
| Base: "large" category flat price | $210.00 |
| × multipliers (all 1.0, good/concrete/easy) | $210.00 |
| Floor at minimum ($100) | $210.00 |
| + travel | $25.00 |
| **Total** | **$235.00** |

No measurement was ever entered, and the price is still exact and
reproducible — this is the structural answer to "a customer who does not
know physical dimensions must still be able to obtain an estimate."

### Scenario 3 — multi-service job with a soft-washed house exterior and an add-on

Driveway (1000 sq ft, concrete, fair condition) + house exterior (1500 sq ft, vinyl siding, good condition, soft wash, default for this service type) + a rust-removal add-on on the driveway.

| Line item | Amount |
|---|---|
| Driveway: 1000 × $0.20 × 1.0 (concrete) × 1.15 (fair) | $230.00 |
| Rust removal (driveway) | $40.00 |
| House exterior: 1500 × $0.18 × 1.0 (vinyl) × 1.0 (good) | $270.00 |
| Soft wash surcharge (house exterior) | $75.00 |
| Travel / equipment fee | $25.00 |
| **Total** | **$640.00** |

The customer was never asked "pressure or soft wash" — soft wash applied
automatically because that's this business's `defaultWashMethod` for
house exteriors.

### Scenario 4 — fence sized by an AI-suggested, customer-confirmed category

Customer photographs a 120-foot wood fence line. The AI's visual
classification suggests `"large"` (coarse category only, never a foot
count), the customer looks at the photos-vs-categories side by side and
confirms the business's "Long run (100+ ft)" category is correct.

| Line item | Amount |
|---|---|
| Fence: "long" category flat price | $140.00 |
| × material (wood-decking, 1.1) | $154.00 |
| Soft wash surcharge (fence) | $40.00 |
| Travel / equipment fee | $25.00 |
| **Total** | **$219.00** |

`sizing.categorySource` on this area is recorded as
`"customer-confirmed-ai-suggestion"` (vs. `"customer-selected"` in Scenario
2) — same price, different provenance, for audit/UX purposes only.

### Scenario 5 — a job that doesn't clear the per-service minimum

A tiny 50 sq ft sidewalk strip: 50 × $0.15 = $7.50, floored to the
sidewalk's $60 minimum, + $25 travel = $85, still below the $150 job
minimum → **$150.00** total, with both a "minimum charge" effect (baked
into the $60 line item) and an explicit "Minimum job price adjustment"
line item visible.

## 4. Adversarial review (post-approval, pre-integration audit)

An independent adversarial pass against commits `8613f5f`/`31ba777`
(detailed findings/severity in the standalone review report) found and
fixed six genuine defects, all confirmed by a failing reproduction *before*
the fix and a passing regression test *after*:

1. **(High)** `assertSaneInputs` never validated any `rules.serviceRates`/
   `addOns`/multiplier numeric field — a `NaN` or `Infinity`
   `pricePerSquareFoot` silently produced a `NaN`/`Infinity` total instead
   of throwing. Fixed: `assertSaneInputs` now sweeps every numeric field in
   `rules` unconditionally, mirroring `windowCleaning.ts`'s own
   `assertSanePricingInputs`.
2. **(Medium)** A negative `minimumCharge`, `softWashSurcharge`, add-on
   `price`, or size-category `price` was never rejected — mostly harmless
   by accident (`Math.max` floors toward the non-negative side in the
   common case) but a real "fails loudly" guarantee violation. Fixed by
   the same sweep.
3. **(Medium)** A missing/`undefined` `sizing` object crashed with a raw,
   unhelpful `TypeError` instead of a clear `Error`; an unrecognized
   `sizing.method` silently fell through to the size-category branch
   instead of being rejected explicitly. Fixed: `assertSaneInputs` now
   validates every area's `sizing` shape up front.
4. **(Medium)** `validatePressureWashingRules` silently accepted a
   `serviceRates` entry for an unrecognized `serviceType` (e.g. a stray
   `"roof"` entry) as valid. Fixed: now explicitly rejected.
5. **(Low)** The "Travel / equipment fee" line item was pushed unrounded,
   the one line item in this file not run through `roundMoney` — a
   deviation from this doc's own "every line item is rounded" rule. Fixed.
6. **(Low, maintainability)** `SERVICE_TYPES`/`SURFACE_MATERIALS`/etc. were
   duplicated verbatim across both validator files. Extracted to a shared
   `pressureWashingConstants.ts`.

Also explicitly verified as **correct, not defects**, with a locking
regression test added for each: duplicate add-on *ids* within one area are
deduplicated (no double charge), but the *same* add-on id applied to two
*different* areas is correctly charged twice (two separate real-world
applications); and two service areas with identical characteristics are
priced as two separate charges, not deduplicated by content (unlike
add-ons, two areas can legitimately represent two distinct physical
surfaces). See the standalone review report for the full adversarial
methodology (confirmed-first, then fixed, for every finding).

## 5. Exact unit test results

Full output of `pnpm --filter @tallyvis/pricing test` after the adversarial
review's fixes (captured verbatim):

```
 ✓ src/__tests__/validatePricingRules.test.ts (10 tests) 6ms
 ✓ src/__tests__/money.test.ts (5 tests) 3ms
 ✓ src/__tests__/windowCleaning.test.ts (6 tests) 4ms
 ✓ src/__tests__/validatePressureWashingRules.test.ts (14 tests) 7ms
 ✓ src/__tests__/validateCharacteristics.test.ts (11 tests) 36ms
 ✓ src/__tests__/validatePricingConfiguration.test.ts (11 tests) 7ms
 ✓ src/__tests__/validatePressureWashingCharacteristics.test.ts (13 tests) 6ms
 ✓ src/__tests__/calculateEstimate.test.ts (5 tests) 5ms
 ✓ src/__tests__/pressureWashing.test.ts (45 tests) 20ms

 Test Files  9 passed (9)
      Tests  120 passed (120)
```

72 of the 120 are pressure-washing-specific (45 + 14 + 13, including 12 new
adversarial-regression tests: 10 in `pressureWashing.test.ts`, 1 in
`validatePressureWashingRules.test.ts`); the remaining 48 are the
pre-existing window-cleaning/shared-infrastructure tests
(`windowCleaning.test.ts`, `calculateEstimate.test.ts`,
`validateCharacteristics.test.ts`, `validatePricingRules.test.ts`,
`validatePricingConfiguration.test.ts`, `money.test.ts`), run unchanged to
confirm zero regression. `@tallyvis/ai` (115 tests) and `@tallyvis/config`
were also re-run after the fixes and remain unaffected. `git diff` against
the Phase-4 base commit confirms zero changes to any file outside the
pressure-washing-specific files (`windowCleaning.ts`, `calculateEstimate.ts`,
`validateCharacteristics.ts`, `validatePricingRules.ts`,
`validatePricingConfiguration.ts`, `money.ts`, `reconcile.ts`, and all of
`services/ai`, `services/api`, `apps/app`, `apps/web`, `packages/config`).

The pressure-washing test suite covers, per the owner's explicit list:
approved service categories (driveway/sidewalk/patio/pool-deck/
house-exterior/fence) × measured and size-category sizing; multipliers
(material, condition, accessibility) applied to both sizing methods;
soft-wash vs. pressure cleaning-method pricing; multi-service estimates
(including mixed sizing methods within one job); per-service and job-wide
minimums; add-on validation (unknown, disabled, inapplicable) and
duplicate-add-on deduplication (including the cross-area case); invalid
configurations (missing rate, no service areas, negative/NaN/infinite
numeric fields anywhere in the rules, malformed/unrecognized sizing); an
unknown/unconfirmed AI classification rejected by the characteristics
validator; rounding precision under fractional multipliers and a
non-2-decimal travel fee; and determinism (identical input → identical
output, no mutation of either argument).

## 6. Customer and business configuration workflows (documentation only — no UI built)

**Customer workflow** (see architecture doc §E for full detail): select
services → photograph each → AI suggests material/condition/concerns/
coarse size category (never a measurement) → for each area, either enter
an exact measurement or confirm/pick a size category, depending on what
the business has configured → review/confirm → priced estimate.

**Business configuration workflow** (see architecture doc §F for full
detail): for each of the six service types, configure an optional
per-square-foot rate and/or one-or-more named size categories (at least
one of the two required), a minimum charge, a default wash method, and a
soft-wash surcharge; configure surface-material and condition multiplier
tables (shared with the accessibility table's existing styling); manage a
generic add-on catalog (label, price, enabled, applicable service types),
optionally starting from the non-priced starter suggestions; set a
job-wide minimum price and travel fee.

## 7. Remaining integration requirements

Unchanged from the parent architecture doc's §H "Future work" list — wiring
the new types into the `JobCharacteristics`/`PricingRules` unions and every
switch that depends on them, the `packages/config` registry, the
`services/ai` schema/prompt/reconciliation work, `services/api`'s real
industry selection, and the `apps/app` UI. None of it is started; all of it
is gated on Phase 5A landing per owner direction.

## 8. Decisions made without explicit owner guidance

1. **Surface-material list reuse for fences** — added `chain-link` and
   `metal`, left `wood-decking`/`composite-decking`/`vinyl-siding` as-is
   rather than renaming to vertical-neutral names (`wood`/`composite`/
   `vinyl`), to avoid touching an already-tested enum before integration.
   **Resolved by the owner:** rename during integration, before this
   becomes a persisted public schema contract — not now. See architecture
   doc §K item 4.
2. **Duplicate add-on selections are deduped, not rejected** — a
   `selectedAddOnIds` array containing the same id twice is treated as one
   selection rather than a validation error, on the reasoning that it's
   almost certainly a UI/caller artifact (e.g. a double-submit) rather than
   deliberate intent, and silently charging twice would be the worse
   failure mode of the two. A validation-level rejection was considered and
   rejected as more likely to produce a confusing error for a harmless
   input.
3. **Multipliers apply identically regardless of sizing method** — a
   size-category's flat price still gets multiplied by
   material/condition/accessibility (see Scenario 2/4 above), rather than
   being treated as an already-final price. This seemed like the more
   useful default (a "Large, poor-condition, pavers" driveway should cost
   more than a "Large, good-condition, concrete" one even when both are
   priced by category) but is a real behavior choice a business might not
   expect — worth confirming.
4. **`defaultWashMethod` is configuration metadata only** — the pricing
   function still requires each area's own explicit `washMethod` rather
   than deriving it from the rate's `defaultWashMethod` itself. This keeps
   the pure function simple (no implicit rule-driven defaulting mixed into
   calculation) but means the "customer is never asked" guarantee is
   actually enforced by the future estimator UI, not by this package. The
   isolated engine's test suite does *not and cannot* verify that
   guarantee — that's inherent to the "isolated, no UI" scope of this
   phase.

## 9. Remaining questions for the owner

All four items previously open in the parent architecture doc's §K
(`packages/config` registry timing, uncertain-AI-finding review policy,
size-category-vs-measured UI default, surface-material naming) were
resolved by the owner alongside approving this adversarial review — see
that section's current text. No open product questions remain from this
document. The only items still outstanding are purely mechanical
integration work, gated on Phase 5A landing (§7).
