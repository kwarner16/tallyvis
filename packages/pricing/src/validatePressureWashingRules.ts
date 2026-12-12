import type { PressureWashingPricingRules, PricingValidationResult } from "@tallyvis/types";
import {
  PRESSURE_WASHING_ACCESSIBILITY_LEVELS as ACCESSIBILITY_LEVELS,
  PRESSURE_WASHING_CONDITION_LEVELS as CONDITION_LEVELS,
  PRESSURE_WASHING_SERVICE_TYPES as SERVICE_TYPES,
  PRESSURE_WASHING_SURFACE_MATERIALS as SURFACE_MATERIALS,
  PRESSURE_WASHING_WASH_METHODS as WASH_METHODS,
} from "./pressureWashingConstants";

/**
 * Standalone counterpart to `validatePricingRules` (window cleaning) for the
 * pressure-washing vertical. Deliberately NOT wired into
 * `validatePricingConfiguration`'s switch yet — see packages/types'
 * "Pressure washing (proposed)" section for why this whole vertical is
 * isolated pending Phase 5A.
 */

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
    // Adversarial-review finding: a stray/corrupted rate entry whose
    // serviceType isn't one of the approved types (e.g. a leftover "roof"
    // entry) previously passed validation silently — it would simply never
    // be selected by any well-typed caller, but that's exactly the kind of
    // "invalid configuration" this validator exists to catch before it's
    // saved, not just before it's priced.
    for (const rate of rules.serviceRates) {
      if (!(SERVICE_TYPES as readonly string[]).includes(rate.serviceType)) {
        errors.push(`Unrecognized service type "${rate.serviceType}" in service rates.`);
      }
    }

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

      const hasPerSquareFoot = rate.pricePerSquareFoot !== undefined;
      if (hasPerSquareFoot && !isNonNegativeNumber(rate.pricePerSquareFoot)) {
        errors.push(`Price per square foot for "${serviceType}" must be a non-negative number when configured.`);
      }

      if (!Array.isArray(rate.sizeCategories)) {
        errors.push(`Size categories for "${serviceType}" must be an array.`);
      } else {
        const categoryIds = new Set<string>();
        for (const category of rate.sizeCategories) {
          if (!category.id) {
            errors.push(`A size category for "${serviceType}" is missing an id.`);
          } else if (categoryIds.has(category.id)) {
            errors.push(`Duplicate size category id "${category.id}" for "${serviceType}".`);
          } else {
            categoryIds.add(category.id);
          }
          if (!category.label) {
            errors.push(`Size category "${category.id ?? "(missing id)"}" for "${serviceType}" is missing a label.`);
          }
          if (!isNonNegativeNumber(category.price)) {
            errors.push(`Size category "${category.id ?? "(missing id)"}" for "${serviceType}" price must be a non-negative number.`);
          }
        }

        if (!hasPerSquareFoot && rate.sizeCategories.length === 0) {
          errors.push(
            `Service type "${serviceType}" must configure either a price per square foot or at least one size category.`,
          );
        }
      }

      if (!isNonNegativeNumber(rate.minimumCharge)) {
        errors.push(`Minimum charge for "${serviceType}" must be a non-negative number.`);
      }
      if (!(WASH_METHODS as readonly string[]).includes(rate.defaultWashMethod)) {
        errors.push(`Default wash method for "${serviceType}" must be one of ${WASH_METHODS.join(", ")}.`);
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
      if (!addOn.label) {
        errors.push(`Add-on "${addOn.id ?? "(missing id)"}" is missing a label.`);
      }
      if (!isNonNegativeNumber(addOn.price)) {
        errors.push(`Add-on "${addOn.id ?? "(missing id)"}" price must be a non-negative number.`);
      }
      if (typeof addOn.enabled !== "boolean") {
        errors.push(`Add-on "${addOn.id ?? "(missing id)"}" "enabled" must be a boolean.`);
      }
      if (!Array.isArray(addOn.applicableServiceTypes) || addOn.applicableServiceTypes.length === 0) {
        errors.push(`Add-on "${addOn.id ?? "(missing id)"}" must declare at least one applicable service type.`);
      } else {
        for (const serviceType of addOn.applicableServiceTypes) {
          if (!(SERVICE_TYPES as readonly string[]).includes(serviceType)) {
            errors.push(`Add-on "${addOn.id ?? "(missing id)"}" references unknown service type "${serviceType}".`);
          }
        }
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
