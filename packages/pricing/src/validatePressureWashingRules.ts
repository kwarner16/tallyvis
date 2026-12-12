import type {
  PressureWashingPricingRules,
  PressureWashingServiceType,
  PressureWashingSurfaceMaterial,
  PricingValidationResult,
} from "@tallyvis/types";

/**
 * Standalone counterpart to `validatePricingRules` (window cleaning) for the
 * pressure-washing vertical. Deliberately NOT wired into
 * `validatePricingConfiguration`'s switch yet — see packages/types'
 * "Pressure washing (proposed)" section for why this whole vertical is
 * isolated pending owner approval.
 */

const SERVICE_TYPES: readonly PressureWashingServiceType[] = [
  "driveway",
  "sidewalk",
  "patio",
  "pool-deck",
  "house-exterior",
];

const SURFACE_MATERIALS: readonly PressureWashingSurfaceMaterial[] = [
  "concrete",
  "pavers",
  "natural-stone",
  "brick",
  "asphalt",
  "wood-decking",
  "composite-decking",
  "vinyl-siding",
  "fiber-cement-siding",
  "stucco",
  "brick-siding",
  "other",
];

const CONDITION_LEVELS: readonly (keyof PressureWashingPricingRules["conditionMultipliers"])[] = [
  "good",
  "fair",
  "poor",
];

const ACCESSIBILITY_LEVELS: readonly (keyof PressureWashingPricingRules["difficultyMultipliers"])[] = [
  "easy",
  "moderate",
  "difficult",
];

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function validatePressureWashingRules(rules: PressureWashingPricingRules): PricingValidationResult {
  const errors: string[] = [];

  if (rules.vertical !== "pressure-washing") {
    errors.push(`Unsupported vertical: "${rules.vertical}"`);
  }

  if (!Array.isArray(rules.serviceRates)) {
    errors.push("Service rates are missing.");
  } else {
    for (const serviceType of SERVICE_TYPES) {
      const matches = rules.serviceRates.filter((r) => r.serviceType === serviceType);
      if (matches.length === 0) {
        errors.push(`Missing a pricing rate for service type "${serviceType}".`);
        continue;
      }
      if (matches.length > 1) {
        errors.push(`More than one pricing rate configured for service type "${serviceType}".`);
      }
      const rate = matches[0];
      if (!rate) continue;
      if (!isNonNegativeNumber(rate.pricePerSquareFoot)) {
        errors.push(`Price per square foot for "${serviceType}" must be a non-negative number.`);
      }
      if (!isNonNegativeNumber(rate.flatRate)) {
        errors.push(`Flat rate for "${serviceType}" must be a non-negative number.`);
      }
      if (typeof rate.useFlatRate !== "boolean") {
        errors.push(`"useFlatRate" for "${serviceType}" must be a boolean.`);
      }
      if (!isNonNegativeNumber(rate.minimumCharge)) {
        errors.push(`Minimum charge for "${serviceType}" must be a non-negative number.`);
      }
      if (!isNonNegativeNumber(rate.softWashSurcharge)) {
        errors.push(`Soft wash surcharge for "${serviceType}" must be a non-negative number.`);
      }
    }
  }

  if (!rules.surfaceMaterialMultipliers || typeof rules.surfaceMaterialMultipliers !== "object") {
    errors.push("Surface material multipliers are missing.");
  } else {
    for (const material of SURFACE_MATERIALS) {
      const value = rules.surfaceMaterialMultipliers[material];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        errors.push(`Surface material multiplier for "${material}" must be a positive number.`);
      }
    }
  }

  if (!rules.conditionMultipliers || typeof rules.conditionMultipliers !== "object") {
    errors.push("Condition multipliers are missing.");
  } else {
    for (const level of CONDITION_LEVELS) {
      const value = rules.conditionMultipliers[level];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        errors.push(`Condition multiplier for "${level}" must be a positive number.`);
      }
    }
  }

  if (!rules.difficultyMultipliers || typeof rules.difficultyMultipliers !== "object") {
    errors.push("Difficulty multipliers are missing.");
  } else {
    for (const level of ACCESSIBILITY_LEVELS) {
      const value = rules.difficultyMultipliers[level];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        errors.push(`Difficulty multiplier for "${level}" must be a positive number.`);
      }
    }
  }

  if (!Array.isArray(rules.addOns)) {
    errors.push("Add-ons must be an array.");
  } else {
    const seenIds = new Set<string>();
    for (const addOn of rules.addOns) {
      if (!addOn.id) {
        errors.push("Every add-on must have an id.");
      } else if (seenIds.has(addOn.id)) {
        errors.push(`Duplicate add-on id "${addOn.id}".`);
      } else {
        seenIds.add(addOn.id);
      }
      if (!isNonNegativeNumber(addOn.price)) {
        errors.push(`Add-on "${addOn.id ?? "(missing id)"}" price must be a non-negative number.`);
      }
    }
  }

  if (!isNonNegativeNumber(rules.minimumJobPrice)) {
    errors.push("Minimum job price must be a non-negative number.");
  }
  if (!isNonNegativeNumber(rules.travelFee)) {
    errors.push("Travel / equipment fee must be a non-negative number.");
  }

  return { valid: errors.length === 0, errors };
}
