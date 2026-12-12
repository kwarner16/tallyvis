import type {
  AccessibilityLevel,
  ConditionLevel,
  PressureWashingCharacteristics,
  PressureWashingServiceType,
  PressureWashingSurfaceMaterial,
  PricingValidationResult,
  WashMethod,
} from "@tallyvis/types";

/**
 * Standalone counterpart to `validateCharacteristics` (window cleaning) for
 * the pressure-washing vertical — same "defensive, never trust a caller"
 * rationale as that file's own comment. NOT wired into
 * `validateCharacteristics`'s switch yet; see packages/types' "Pressure
 * washing (proposed)" section.
 *
 * `squareFootage`'s range is intentionally generous (residential service
 * areas, not commercial lots) and its own validity says nothing about
 * whether the value was ever customer-confirmed — that is
 * `measurementSource`'s job, checked separately below.
 */

const STORIES_RANGE = { min: 1, max: 6 };
const SQUARE_FOOTAGE_RANGE = { min: 0, max: 20_000 };
const LABOR_HOURS_RANGE = { min: 0, max: 200 };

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
const WASH_METHODS: readonly WashMethod[] = ["pressure", "soft"];
const ACCESSIBILITY_LEVELS: readonly AccessibilityLevel[] = ["easy", "moderate", "difficult"];
const CONDITION_LEVELS: readonly ConditionLevel[] = ["good", "fair", "poor"];
const MEASUREMENT_SOURCES = ["customer-entered", "customer-confirmed-ai-estimate"] as const;

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function isFiniteNumberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isFiniteIntegerInRange(value: unknown, min: number, max: number): value is number {
  return isFiniteNumberInRange(value, min, max) && Number.isInteger(value);
}

export function validatePressureWashingCharacteristics(
  characteristics: PressureWashingCharacteristics,
): PricingValidationResult {
  const errors: string[] = [];

  if (characteristics.vertical !== "pressure-washing") {
    errors.push(`Unsupported vertical: "${characteristics.vertical}"`);
  }

  if (!isFiniteIntegerInRange(characteristics.stories, STORIES_RANGE.min, STORIES_RANGE.max)) {
    errors.push(`stories must be an integer between ${STORIES_RANGE.min} and ${STORIES_RANGE.max}.`);
  }
  if (!isFiniteNumberInRange(characteristics.estimatedLaborHours, LABOR_HOURS_RANGE.min, LABOR_HOURS_RANGE.max)) {
    errors.push(`estimatedLaborHours must be a number between ${LABOR_HOURS_RANGE.min} and ${LABOR_HOURS_RANGE.max}.`);
  }

  if (!Array.isArray(characteristics.serviceAreas) || characteristics.serviceAreas.length === 0) {
    errors.push("At least one service area is required.");
    return { valid: false, errors };
  }

  const seenIds = new Set<string>();
  characteristics.serviceAreas.forEach((area, index) => {
    const prefix = `Service area ${index + 1}`;

    if (!area.id) {
      errors.push(`${prefix} is missing an id.`);
    } else if (seenIds.has(area.id)) {
      errors.push(`Duplicate service area id "${area.id}".`);
    } else {
      seenIds.add(area.id);
    }

    if (!isOneOf(area.serviceType, SERVICE_TYPES)) {
      errors.push(`${prefix}: serviceType must be one of ${SERVICE_TYPES.join(", ")}.`);
    }
    if (!isOneOf(area.surfaceMaterial, SURFACE_MATERIALS)) {
      errors.push(`${prefix}: surfaceMaterial must be one of ${SURFACE_MATERIALS.join(", ")}.`);
    }
    if (!isOneOf(area.washMethod, WASH_METHODS)) {
      errors.push(`${prefix}: washMethod must be one of ${WASH_METHODS.join(", ")}.`);
    }
    if (!isOneOf(area.condition, CONDITION_LEVELS)) {
      errors.push(`${prefix}: condition must be one of ${CONDITION_LEVELS.join(", ")}.`);
    }
    if (!isOneOf(area.accessibility, ACCESSIBILITY_LEVELS)) {
      errors.push(`${prefix}: accessibility must be one of ${ACCESSIBILITY_LEVELS.join(", ")}.`);
    }
    if (!isFiniteNumberInRange(area.squareFootage, SQUARE_FOOTAGE_RANGE.min, SQUARE_FOOTAGE_RANGE.max)) {
      errors.push(`${prefix}: squareFootage must be a number between ${SQUARE_FOOTAGE_RANGE.min} and ${SQUARE_FOOTAGE_RANGE.max}.`);
    }
    if (!isOneOf(area.measurementSource, MEASUREMENT_SOURCES)) {
      errors.push(`${prefix}: measurementSource must be one of ${MEASUREMENT_SOURCES.join(", ")}.`);
    }
    if (!Array.isArray(area.selectedAddOnIds)) {
      errors.push(`${prefix}: selectedAddOnIds must be an array.`);
    }
  });

  return { valid: errors.length === 0, errors };
}
