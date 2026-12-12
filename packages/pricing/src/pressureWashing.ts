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
};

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
    if (!Number.isFinite(area.squareFootage) || area.squareFootage < 0) {
      throw new Error(`Invalid service area "${area.id}": squareFootage must be a non-negative number, got ${area.squareFootage}`);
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

/**
 * Pure pricing calculation for the pressure-washing vertical — same
 * boundary contract as `calculateWindowCleaningEstimate`: no AI, no HTTP, no
 * database, deterministic given its inputs. Supports multiple service areas
 * (e.g. a driveway and a house exterior) priced together in one estimate,
 * each with its own surface material, condition, accessibility, wash
 * method, and optional add-ons.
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

    const base = rate.useFlatRate ? rate.flatRate : area.squareFootage * rate.pricePerSquareFoot;
    const materialMultiplier = rules.surfaceMaterialMultipliers[area.surfaceMaterial] ?? 1;
    const conditionMultiplier = rules.conditionMultipliers[area.condition] ?? 1;
    const accessibilityMultiplier = rules.difficultyMultipliers[area.accessibility] ?? 1;

    const adjusted = base * materialMultiplier * conditionMultiplier * accessibilityMultiplier;
    const withMinimum = Math.max(adjusted, rate.minimumCharge);

    const measurementNote =
      area.measurementSource === "customer-confirmed-ai-estimate" ? ", AI estimate confirmed" : "";
    const sizeLabel = rate.useFlatRate ? "flat rate" : `${area.squareFootage} sq ft${measurementNote}`;
    lineItems.push({
      label: `${SERVICE_TYPE_LABELS[area.serviceType]} (${area.surfaceMaterial}, ${sizeLabel})`,
      amount: round2(withMinimum),
    });

    if (area.washMethod === "soft" && rate.softWashSurcharge > 0) {
      lineItems.push({
        label: `Soft wash surcharge (${SERVICE_TYPE_LABELS[area.serviceType]})`,
        amount: round2(rate.softWashSurcharge),
      });
    }

    for (const addOnId of area.selectedAddOnIds) {
      const addOn = rules.addOns.find((a) => a.id === addOnId);
      if (!addOn) {
        throw new Error(`Service area "${area.id}" selected unknown add-on "${addOnId}".`);
      }
      lineItems.push({
        label: `${addOn.label} (${SERVICE_TYPE_LABELS[area.serviceType]})`,
        amount: round2(addOn.price),
      });
    }

    areasSubtotal += withMinimum + (area.washMethod === "soft" ? rate.softWashSurcharge : 0);
    for (const addOnId of area.selectedAddOnIds) {
      const addOn = rules.addOns.find((a) => a.id === addOnId)!;
      areasSubtotal += addOn.price;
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
