import { describe, expect, it } from "vitest";
import type {
  PressureWashingCharacteristics,
  PressureWashingServiceArea,
  PressureWashingSizingInput,
} from "@tallyvis/types";
import { validatePressureWashingCharacteristics } from "../validatePressureWashingCharacteristics";

function measured(squareFootage: number): PressureWashingSizingInput {
  return { method: "measured", squareFootage, measurementSource: "customer-entered" };
}

function area(overrides: Partial<PressureWashingServiceArea> = {}): PressureWashingServiceArea {
  return {
    id: "area-1",
    serviceType: "driveway",
    surfaceMaterial: "concrete",
    washMethod: "pressure",
    condition: "good",
    accessibility: "easy",
    sizing: measured(600),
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
  it("accepts a valid single-area job with measured sizing", () => {
    expect(validatePressureWashingCharacteristics(characteristics())).toEqual({ valid: true, errors: [] });
  });

  it("accepts a valid job sized by a business-defined category, with no measurement", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({
        serviceAreas: [area({ sizing: { method: "size-category", sizeCategoryId: "small", categorySource: "customer-selected" } })],
      }),
    );
    expect(result).toEqual({ valid: true, errors: [] });
  });

  it("accepts an AI-suggested-then-confirmed size category", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({
        serviceAreas: [
          area({ sizing: { method: "size-category", sizeCategoryId: "small", categorySource: "customer-confirmed-ai-suggestion" } }),
        ],
      }),
    );
    expect(result).toEqual({ valid: true, errors: [] });
  });

  it("accepts the fence service type (approved category)", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area({ serviceType: "fence", surfaceMaterial: "chain-link" })] }),
    );
    expect(result).toEqual({ valid: true, errors: [] });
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

  it("rejects squareFootage out of range for measured sizing", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area({ sizing: measured(-5) })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("squareFootage"))).toBe(true);
  });

  it("rejects an empty sizeCategoryId for size-category sizing", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({
        serviceAreas: [area({ sizing: { method: "size-category", sizeCategoryId: "", categorySource: "customer-selected" } })],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("sizeCategoryId"))).toBe(true);
  });

  it("rejects an unrecognized sizing.method", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({ serviceAreas: [area({ sizing: { method: "ai-measured" } as never })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("sizing.method"))).toBe(true);
  });

  it("rejects an unconfirmed/unknown AI size classification reaching a category source (e.g. an unconfirmed AI tag)", () => {
    const result = validatePressureWashingCharacteristics(
      characteristics({
        serviceAreas: [
          area({ sizing: { method: "size-category", sizeCategoryId: "small", categorySource: "ai-suggested-unconfirmed" as never } }),
        ],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("categorySource"))).toBe(true);
  });

  it("rejects stories out of range", () => {
    const result = validatePressureWashingCharacteristics(characteristics({ stories: 0 }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("stories"))).toBe(true);
  });
});
