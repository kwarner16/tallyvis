import { describe, expect, it } from "vitest";
import type { PressureWashingPricingRules } from "@tallyvis/types";
import { validatePressureWashingRules } from "../validatePressureWashingRules";

function validRules(): PressureWashingPricingRules {
  return {
    vertical: "pressure-washing",
    serviceRates: [
      { serviceType: "driveway", pricePerSquareFoot: 0.2, sizeCategories: [{ id: "small", label: "Small", price: 120 }], minimumCharge: 100, defaultWashMethod: "pressure", softWashSurcharge: 0 },
      { serviceType: "sidewalk", pricePerSquareFoot: 0.15, sizeCategories: [], minimumCharge: 60, defaultWashMethod: "pressure", softWashSurcharge: 0 },
      { serviceType: "patio", pricePerSquareFoot: 0.25, sizeCategories: [], minimumCharge: 100, defaultWashMethod: "pressure", softWashSurcharge: 0 },
      { serviceType: "pool-deck", pricePerSquareFoot: 0.3, sizeCategories: [], minimumCharge: 120, defaultWashMethod: "pressure", softWashSurcharge: 0 },
      { serviceType: "house-exterior", pricePerSquareFoot: 0.18, sizeCategories: [], minimumCharge: 200, defaultWashMethod: "soft", softWashSurcharge: 75 },
      { serviceType: "fence", sizeCategories: [{ id: "standard", label: "Standard", price: 90 }], minimumCharge: 75, defaultWashMethod: "soft", softWashSurcharge: 50 },
    ],
    surfaceMaterialMultipliers: {
      concrete: 1,
      pavers: 1.2,
      "natural-stone": 1.3,
      brick: 1.15,
      asphalt: 1,
      "wood-decking": 1.1,
      "composite-decking": 1,
      "vinyl-siding": 1,
      "fiber-cement-siding": 1.1,
      stucco: 1.2,
      "brick-siding": 1.15,
      "chain-link": 1,
      metal: 1.1,
      other: 1,
    },
    conditionMultipliers: { good: 1, fair: 1.15, poor: 1.35 },
    difficultyMultipliers: { easy: 1, moderate: 1.15, difficult: 1.35 },
    addOns: [
      { id: "rust-treatment", label: "Rust stain treatment", price: 40, enabled: true, applicableServiceTypes: ["driveway", "patio"] },
    ],
    minimumJobPrice: 150,
    travelFee: 25,
  };
}

describe("validatePressureWashingRules", () => {
  it("accepts a fully populated, valid rule set", () => {
    expect(validatePressureWashingRules(validRules())).toEqual({ valid: true, errors: [] });
  });

  it("accepts a service rate with size categories but no per-square-foot price (fence, as approved)", () => {
    const rules = validRules();
    expect(validatePressureWashingRules(rules).valid).toBe(true);
  });

  it("rejects a rule set missing a rate for one of the six required service types", () => {
    const rules = validRules();
    rules.serviceRates = rules.serviceRates.filter((r) => r.serviceType !== "fence");

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('"fence"'))).toBe(true);
  });

  it("rejects a service rate with neither a per-square-foot price nor any size category", () => {
    const rules = validRules();
    const sidewalk = rules.serviceRates.find((r) => r.serviceType === "sidewalk")!;
    sidewalk.pricePerSquareFoot = undefined;
    sidewalk.sizeCategories = [];

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("must configure either a price per square foot or at least one size category"))).toBe(true);
  });

  it("rejects a negative price per square foot", () => {
    const rules = validRules();
    rules.serviceRates[0]!.pricePerSquareFoot = -1;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Price per square foot"))).toBe(true);
  });

  it("rejects a duplicate size category id within one service type", () => {
    const rules = validRules();
    rules.serviceRates[0]!.sizeCategories.push({ id: "small", label: "Also small", price: 130 });

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate size category id"))).toBe(true);
  });

  it("rejects an invalid defaultWashMethod", () => {
    const rules = validRules();
    rules.serviceRates[0]!.defaultWashMethod = "pressure-washing" as never;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Default wash method"))).toBe(true);
  });

  it("rejects a zero or negative surface material multiplier", () => {
    const rules = validRules();
    rules.surfaceMaterialMultipliers.pavers = 0;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("pavers"))).toBe(true);
  });

  it("rejects a duplicate add-on id", () => {
    const rules = validRules();
    rules.addOns.push({ id: "rust-treatment", label: "Duplicate", price: 10, enabled: true, applicableServiceTypes: ["driveway"] });

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate add-on"))).toBe(true);
  });

  it("rejects an add-on with no applicable service types", () => {
    const rules = validRules();
    rules.addOns[0]!.applicableServiceTypes = [];

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("at least one applicable service type"))).toBe(true);
  });

  it("rejects an add-on referencing an unknown service type", () => {
    const rules = validRules();
    rules.addOns[0]!.applicableServiceTypes = ["gutter-cleaning" as never];

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("unknown service type"))).toBe(true);
  });

  it("rejects an add-on missing the enabled flag", () => {
    const rules = validRules();
    // @ts-expect-error — deliberately malformed to test the runtime guard
    delete rules.addOns[0]!.enabled;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('"enabled"'))).toBe(true);
  });

  it("rejects the wrong vertical", () => {
    const rules = { ...validRules(), vertical: "window-cleaning" } as unknown as PressureWashingPricingRules;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
  });

  // Adversarial review finding: a stray rate entry whose serviceType isn't
  // one of the approved six previously passed validation silently.
  it("rejects a service rate for an unrecognized service type", () => {
    const rules = validRules();
    rules.serviceRates.push({
      serviceType: "roof" as never,
      pricePerSquareFoot: 1,
      sizeCategories: [],
      minimumCharge: 0,
      defaultWashMethod: "pressure",
      softWashSurcharge: 0,
    });

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('Unrecognized service type "roof"'))).toBe(true);
  });
});
