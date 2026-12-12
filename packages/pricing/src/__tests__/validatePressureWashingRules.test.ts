import { describe, expect, it } from "vitest";
import type { PressureWashingPricingRules } from "@tallyvis/types";
import { validatePressureWashingRules } from "../validatePressureWashingRules";

function validRules(): PressureWashingPricingRules {
  return {
    vertical: "pressure-washing",
    serviceRates: [
      { serviceType: "driveway", pricePerSquareFoot: 0.2, flatRate: 150, useFlatRate: false, minimumCharge: 100, softWashSurcharge: 0 },
      { serviceType: "sidewalk", pricePerSquareFoot: 0.15, flatRate: 75, useFlatRate: false, minimumCharge: 60, softWashSurcharge: 0 },
      { serviceType: "patio", pricePerSquareFoot: 0.25, flatRate: 125, useFlatRate: false, minimumCharge: 100, softWashSurcharge: 0 },
      { serviceType: "pool-deck", pricePerSquareFoot: 0.3, flatRate: 150, useFlatRate: false, minimumCharge: 120, softWashSurcharge: 0 },
      { serviceType: "house-exterior", pricePerSquareFoot: 0.18, flatRate: 300, useFlatRate: false, minimumCharge: 200, softWashSurcharge: 75 },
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
      other: 1,
    },
    conditionMultipliers: { good: 1, fair: 1.15, poor: 1.35 },
    difficultyMultipliers: { easy: 1, moderate: 1.15, difficult: 1.35 },
    addOns: [{ id: "rust-treatment", label: "Rust stain treatment", price: 40 }],
    minimumJobPrice: 150,
    travelFee: 25,
  };
}

describe("validatePressureWashingRules", () => {
  it("accepts a fully populated, valid rule set", () => {
    expect(validatePressureWashingRules(validRules())).toEqual({ valid: true, errors: [] });
  });

  it("rejects a rule set missing a rate for one of the five required service types", () => {
    const rules = validRules();
    rules.serviceRates = rules.serviceRates.filter((r) => r.serviceType !== "pool-deck");

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('"pool-deck"'))).toBe(true);
  });

  it("rejects a negative price per square foot", () => {
    const rules = validRules();
    rules.serviceRates[0]!.pricePerSquareFoot = -1;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Price per square foot"))).toBe(true);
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
    rules.addOns.push({ id: "rust-treatment", label: "Duplicate", price: 10 });

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate add-on"))).toBe(true);
  });

  it("rejects the wrong vertical", () => {
    const rules = { ...validRules(), vertical: "window-cleaning" } as unknown as PressureWashingPricingRules;

    const result = validatePressureWashingRules(rules);
    expect(result.valid).toBe(false);
  });
});
