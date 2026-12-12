import { describe, expect, it } from "vitest";
import type { PressureWashingCharacteristics, PressureWashingServiceArea } from "@tallyvis/types";
import { validatePressureWashingCharacteristics } from "../validatePressureWashingCharacteristics";

function area(overrides: Partial<PressureWashingServiceArea> = {}): PressureWashingServiceArea {
  return {
    id: "area-1",
    serviceType: "driveway",
    surfaceMaterial: "concrete",
    washMethod: "pressure",
    condition: "good",
    accessibility: "easy",
    squareFootage: 600,
    measurementSource: "customer-entered",
    selectedAddOnIds: [],
    ...overrides,
  };
}

function characteristics(overrides: Partial<PressureWashingCharacteristics> = {}): PressureWashingCharacteristics {
  return {
    vertical: "pressure-washing",
    serviceAreas: [area()],
    stories: 1,
    estimatedLaborHours: 2,
    ...overrides,
  };
}

describe("validatePressureWashingCharacteristics", () => {
  it("accepts a valid single-area job", () => {
    expect(validatePressureWashingCharacteristics(characteristics())).toEqual({ valid: true, errors: [] });
  });

  it("accepts a valid multi-area job", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({
        serviceAreas: [area(), area({ id: "area-2", serviceType: "patio", surfaceMaterial: "pavers" })],
      }),
    );
    expect(result).toEqual({ valid: true, errors: [] });
  });

  it("rejects an empty serviceAreas array", () => {
    const result = validatePressureWashingCharacteristics(characteristics({ serviceAreas: [] }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("At least one service area"))).toBe(true);
  });

  it("rejects duplicate service area ids", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area(), area({ surfaceMaterial: "pavers" })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate service area id"))).toBe(true);
  });

  it("rejects an invalid surfaceMaterial", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area({ surfaceMaterial: "marble" as never })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("surfaceMaterial"))).toBe(true);
  });

  it("rejects squareFootage out of range", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area({ squareFootage: -5 })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("squareFootage"))).toBe(true);
  });

  it("rejects an invalid measurementSource", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area({ measurementSource: "ai-unconfirmed" as never })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("measurementSource"))).toBe(true);
  });

  it("rejects stories out of range", () => {
    const result = validatePressureWashingCharacteristics(characteristics({ stories: 0 }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("stories"))).toBe(true);
  });
});
