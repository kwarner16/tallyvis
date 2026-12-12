import type {
  AccessibilityLevel,
  ConditionLevel,
  PressureWashingServiceType,
  PressureWashingSurfaceMaterial,
  WashMethod,
} from "@tallyvis/types";

/**
 * Single source of truth for the pressure-washing vertical's runtime
 * enumerations, shared by `validatePressureWashingRules.ts` and
 * `validatePressureWashingCharacteristics.ts` (both previously kept their
 * own identical copies of these lists — a maintainability hazard found in
 * adversarial review: the two files could silently drift apart, e.g. one
 * file's list gaining a new surface material without the other). These
 * mirror the `@tallyvis/types` union types one-for-one; duplicated as
 * runtime arrays only because TypeScript union members aren't enumerable
 * at runtime (the same reason `validateCharacteristics.ts` keeps its own
 * local `WINDOW_TYPES` array for window cleaning).
 */

export const PRESSURE_WASHING_SERVICE_TYPES: readonly PressureWashingServiceType[] = [
  "driveway",
  "sidewalk",
  "patio",
  "pool-deck",
  "house-exterior",
  "fence",
];

export const PRESSURE_WASHING_SURFACE_MATERIALS: readonly PressureWashingSurfaceMaterial[] = [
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
  "chain-link",
  "metal",
  "other",
];

export const PRESSURE_WASHING_WASH_METHODS: readonly WashMethod[] = ["pressure", "soft"];

export const PRESSURE_WASHING_ACCESSIBILITY_LEVELS: readonly AccessibilityLevel[] = [
  "easy",
  "moderate",
  "difficult",
];

export const PRESSURE_WASHING_CONDITION_LEVELS: readonly ConditionLevel[] = ["good", "fair", "poor"];
