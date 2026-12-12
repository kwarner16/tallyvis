import type {
  ConfidenceLevel,
  Estimate,
  EstimateLineItem,
  PressureWashingCharacteristics,
  PressureWashingPricingRules,
  PressureWashingServiceArea,
  PressureWashingServiceRate,
} from "@tallyvis/types";
import { roundMoney as round2 } from "./money";

const CURRENCY = "USD";

const SERVICE_TYPE_LABELS: Record<PressureWashingServiceArea["serviceType"], string> = {
  driveway: "Driveway",
  sidewalk: "Sidewalk",
  patio: "Patio",
  "pool-deck": "Pool deck",
  "house-exterior": "House exterior",
  fence: "Fence",
};

/**
 * ============================= Order of operations =========================
 * Per service area, in this exact order:
 *
 *   1. Base price — from the area's CONFIRMED sizing input:
 *        - `sizing.method === "measured"`:      squareFootage * pricePerSquareFoot
 *        - `sizing.method === "size-category"`: the matching size category's flat price
 *   2. Multiply by surfaceMaterialMultiplier (this area's surfaceMaterial)
 *   3. Multiply by conditionMultiplier (this area's condition)
 *   4. Multiply by difficultyMultiplier (this area's accessibility)
 *   5. Floor at the service type's minimumCharge
 *   6. Add softWashSurcharge (flat add, NOT multiplied by any of the above) when washMethod === "soft"
 *   7. Add each selected add-on's price (flat add; a given add-on id is
 *      charged at most once per area even if listed more than once in
 *      `selectedAddOnIds` — see `uniqueAddOnIds` below)
 *   8. Round to the nearest cent — this area's line item amount
 *
 * Then, across the whole job:
 *
 *   9.  Sum every area's amount from step 8
 *   10. Add the job-wide travelFee (flat, once — not per area)
 *   11. Round to the nearest cent — the subtotal
 *   12. Floor the subtotal at minimumJobPrice (job-wide, after travel)
 *   13. Round to the nearest cent — the final total
 *
 * Every intermediate dollar amount that becomes its own line item is
 * rounded via `roundMoney` before being added to the running total, so a
 * displayed line item always equals exactly what was added — no line item
 * is a rounded display of an un-rounded number used internally.
 * ============================================================================
 */

/**
 * Same role as `windowCleaning.ts`'s `assertSanePricingInputs` — a last line
 * of defense so a malformed value (bad default, upstream bug, an
 * unconfirmed AI figure that should never have reached here) fails loudly
 * instead of silently producing NaN/Infinity/negative prices. Not a
 * replacement for `validatePressureWashingCharacteristics`/
 * `validatePressureWashingRules`, which exist to give a business/customer a
 * helpful, itemized message before this function is ever called.
 */
function assertSaneInputs(
  characteristics: PressureWashingCharacteristics,
  rules: PressureWashingPricingRules,
): void {
  if (!Number.isFinite(characteristics.stories) || characteristics.stories < 1) {
    throw new Error(`Invalid characteristic "stories": expected a positive number, got ${characteristics.stories}`);
  }
  if (!Number.isFinite(characteristics.estimatedLaborHours) || characteristics.estimatedLaborHours < 0) {
    throw new Error(
      `Invalid characteristic "estimatedLaborHours": expected a non-negative number, got ${characteristics.estimatedLaborHours}`,
    );
  }
  if (characteristics.serviceAreas.length === 0) {
    throw new Error("A pressure washing job must have at least one service area.");
  }

  for (const area of characteristics.serviceAreas) {
    if (area.sizing.method === "measured") {
      if (!Number.isFinite(area.sizing.squareFootage) || area.sizing.squareFootage < 0) {
        throw new Error(
          `Invalid service area "${area.id}": squareFootage must be a non-negative number, got ${area.sizing.squareFootage}`,
        );
      }
    }
  }

  if (!Number.isFinite(rules.minimumJobPrice) || rules.minimumJobPrice < 0) {
    throw new Error(`Invalid pricing rule "minimumJobPrice": expected a non-negative number, got ${rules.minimumJobPrice}`);
  }
  if (!Number.isFinite(rules.travelFee) || rules.travelFee < 0) {
    throw new Error(`Invalid pricing rule "travelFee": expected a non-negative number, got ${rules.travelFee}`);
  }
}

function rateFor(
  serviceType: PressureWashingServiceArea["serviceType"],
  rules: PressureWashingPricingRules,
): PressureWashingServiceRate {
  const rate = rules.serviceRates.find((r) => r.serviceType === serviceType);
  if (!rate) {
    throw new Error(`No pricing rate configured for service type "${serviceType}".`);
  }
  return rate;
}

/** Step 1 — resolve the confirmed sizing input into a base price, per the order-of-operations comment above. */
function baseAmountFor(area: PressureWashingServiceArea, rate: PressureWashingServiceRate): number {
  const sizing = area.sizing;
  if (sizing.method === "measured") {
    if (rate.pricePerSquareFoot === undefined) {
      throw new Error(
        `Service area "${area.id}": service type "${area.serviceType}" is not configured for measured (per-square-foot) pricing.`,
      );
    }
    return sizing.squareFootage * rate.pricePerSquareFoot;
  }

  const category = rate.sizeCategories.find((c) => c.id === sizing.sizeCategoryId);
  if (!category) {
    throw new Error(
      `Service area "${area.id}": unknown size category "${sizing.sizeCategoryId}" for service type "${area.serviceType}".`,
    );
  }
  return category.price;
}

function sizeLabelFor(area: PressureWashingServiceArea, rate: PressureWashingServiceRate): string {
  const sizing = area.sizing;
  if (sizing.method === "measured") {
    return `${sizing.squareFootage} sq ft`;
  }
  const category = rate.sizeCategories.find((c) => c.id === sizing.sizeCategoryId);
  const label = category?.label ?? sizing.sizeCategoryId;
  const confirmedNote = sizing.categorySource === "customer-confirmed-ai-suggestion" ? ", AI suggestion confirmed" : "";
  return `${label}${confirmedNote}`;
}

/**
 * Pure pricing calculation for the pressure-washing vertical — same
 * boundary contract as `calculateWindowCleaningEstimate`: no AI, no HTTP, no
 * database, deterministic given its inputs (same inputs always produce the
 * same output; nothing here reads the clock, randomness, or any ambient
 * state). Supports multiple service areas (e.g. a driveway and a house
 * exterior) priced together in one estimate, each with its own surface
 * material, condition, accessibility, wash method, sizing input, and
 * optional add-ons. See the "Order of operations" comment above for the
 * exact, deliberate sequence of multipliers/floors/rounding.
 *
 * NOT YET wired into `calculateEstimate()` — see packages/types' "Pressure
 * washing (proposed)" section for why. Callers must call this directly
 * until that integration is approved and implemented.
 */
export function calculatePressureWashingEstimate(
  characteristics: PressureWashingCharacteristics,
  rules: PressureWashingPricingRules,
  confidence: ConfidenceLevel = "high",
): Estimate {
  assertSaneInputs(characteristics, rules);

  const lineItems: EstimateLineItem[] = [];
  let areasSubtotal = 0;

  for (const area of characteristics.serviceAreas) {
    const rate = rateFor(area.serviceType, rules);

    const base = baseAmountFor(area, rate);
    const materialMultiplier = rules.surfaceMaterialMultipliers[area.surfaceMaterial] ?? 1;
    const conditionMultiplier = rules.conditionMultipliers[area.condition] ?? 1;
    const accessibilityMultiplier = rules.difficultyMultipliers[area.accessibility] ?? 1;

    const adjusted = base * materialMultiplier * conditionMultiplier * accessibilityMultiplier;
    const withMinimum = round2(Math.max(adjusted, rate.minimumCharge));

    lineItems.push({
      label: `${SERVICE_TYPE_LABELS[area.serviceType]} (${area.surfaceMaterial}, ${sizeLabelFor(area, rate)})`,
      amount: withMinimum,
    });
    areasSubtotal += withMinimum;

    if (area.washMethod === "soft" && rate.softWashSurcharge > 0) {
      const surcharge = round2(rate.softWashSurcharge);
      lineItems.push({ label: `Soft wash surcharge (${SERVICE_TYPE_LABELS[area.serviceType]})`, amount: surcharge });
      areasSubtotal += surcharge;
    }

    // Dedupe: the same add-on selected more than once for one area is
    // charged exactly once — a caller error (e.g. a UI double-submitting a
    // selection) must never silently double-charge a customer.
    const uniqueAddOnIds = [...new Set(area.selectedAddOnIds)];
    for (const addOnId of uniqueAddOnIds) {
      const addOn = rules.addOns.find((a) => a.id === addOnId);
      if (!addOn) {
        throw new Error(`Service area "${area.id}" selected unknown add-on "${addOnId}".`);
      }
      if (!addOn.enabled) {
        throw new Error(`Service area "${area.id}" selected add-on "${addOnId}", which is currently disabled.`);
      }
      if (!addOn.applicableServiceTypes.includes(area.serviceType)) {
        throw new Error(
          `Service area "${area.id}": add-on "${addOnId}" is not applicable to service type "${area.serviceType}".`,
        );
      }
      const addOnAmount = round2(addOn.price);
      lineItems.push({ label: `${addOn.label} (${SERVICE_TYPE_LABELS[area.serviceType]})`, amount: addOnAmount });
      areasSubtotal += addOnAmount;
    }
  }

  if (rules.travelFee > 0) {
    lineItems.push({ label: "Travel / equipment fee", amount: rules.travelFee });
  }

  const subtotal = round2(areasSubtotal + rules.travelFee);
  let total = subtotal;

  if (total < rules.minimumJobPrice) {
    lineItems.push({
      label: "Minimum job price adjustment",
      amount: round2(rules.minimumJobPrice - total),
    });
    total = rules.minimumJobPrice;
  }

  return {
    lineItems,
    subtotal,
    total: round2(total),
    currency: CURRENCY,
    confidence,
  };
}
