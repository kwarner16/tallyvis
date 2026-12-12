import { describe, expect, it } from "vitest";
import type {
  PressureWashingCharacteristics,
  PressureWashingPricingRules,
  PressureWashingServiceArea,
} from "@tallyvis/types";
import { calculatePressureWashingEstimate } from "../pressureWashing";

const baseRules: PressureWashingPricingRules = {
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

function driveway(overrides: Partial<PressureWashingServiceArea> = {}): PressureWashingServiceArea {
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

function characteristicsFor(areas: PressureWashingServiceArea[]): PressureWashingCharacteristics {
  return { vertical: "pressure-washing", serviceAreas: areas, stories: 1, estimatedLaborHours: 2 };
}

describe("calculatePressureWashingEstimate", () => {
  it("prices a single service area by square footage", () => {
    const estimate = calculatePressureWashingEstimate(characteristicsFor([driveway()]), baseRules);

    // 600 sq ft * $0.20 = 120, concrete multiplier 1, good condition 1, easy access 1 -> 120
    // above the $100 per-service minimum, + $25 travel = 145, below the $150 job minimum -> 150
    expect(estimate.total).toBe(150);
    expect(estimate.lineItems.some((item) => item.label.includes("Minimum job price"))).toBe(true);
  });

  it("applies surface material and condition multipliers multiplicatively", () => {
    const estimate = calculatePressureWashingEstimate(
      characteristicsFor([driveway({ surfaceMaterial: "pavers", condition: "poor", squareFootage: 1000 })]),
      baseRules,
    );

    // 1000 * 0.20 = 200, * 1.2 (pavers) * 1.35 (poor) = 324, + travel 25 = 349
    expect(estimate.total).toBe(349);
  });

  it("enforces the per-service minimum charge before the job-wide minimum", () => {
    const estimate = calculatePressureWashingEstimate(
      characteristicsFor([driveway({ squareFootage: 50 })]),
      baseRules,
    );

    // 50 * 0.20 = 10, below the $100 driveway minimum -> 100, + travel 25 = 125, below $150 job minimum -> 150
    expect(estimate.total).toBe(150);
  });

  it("uses the flat rate instead of square footage when configured", () => {
    const flatRateRules: PressureWashingPricingRules = {
      ...baseRules,
      serviceRates: baseRules.serviceRates.map((r) =>
        r.serviceType === "driveway" ? { ...r, useFlatRate: true, flatRate: 175 } : r,
      ),
    };

    const estimate = calculatePressureWashingEstimate(
      characteristicsFor([driveway({ squareFootage: 5000 })]),
      flatRateRules,
    );

    // flat $175 regardless of square footage, + travel 25 = 200
    expect(estimate.total).toBe(200);
  });

  it("adds a soft-wash surcharge only for areas using the soft-wash method", () => {
    const area = driveway({
      id: "house-1",
      serviceType: "house-exterior",
      surfaceMaterial: "vinyl-siding",
      washMethod: "soft",
      squareFootage: 1500,
    });
    const estimate = calculatePressureWashingEstimate(characteristicsFor([area]), baseRules);

    expect(estimate.lineItems.some((item) => item.label.startsWith("Soft wash surcharge"))).toBe(true);
    // 1500 * 0.18 = 270, vinyl-siding multiplier 1, good 1, easy 1 = 270, + soft wash surcharge 75 + travel 25 = 370
    expect(estimate.total).toBe(370);
  });

  it("prices multiple service areas together in one estimate", () => {
    const estimate = calculatePressureWashingEstimate(
      characteristicsFor([
        driveway({ squareFootage: 1000 }),
        driveway({ id: "area-2", serviceType: "patio", surfaceMaterial: "pavers", squareFootage: 400 }),
      ]),
      baseRules,
    );

    // driveway: 1000*0.20=200, patio: 400*0.25*1.2(pavers)=120, sum 320 + travel 25 = 345
    expect(estimate.total).toBe(345);
    expect(estimate.lineItems.filter((item) => item.label.startsWith("Driveway") || item.label.startsWith("Patio"))).toHaveLength(2);
  });

  it("adds selected add-ons as their own line items", () => {
    const estimate = calculatePressureWashingEstimate(
      characteristicsFor([driveway({ squareFootage: 1000, selectedAddOnIds: ["rust-treatment"] })]),
      baseRules,
    );

    // 1000*0.20=200 + addon 40 + travel 25 = 265
    expect(estimate.total).toBe(265);
    expect(estimate.lineItems.some((item) => item.label.startsWith("Rust stain treatment"))).toBe(true);
  });

  it("throws when a service area references an unknown add-on", () => {
    expect(() =>
      calculatePressureWashingEstimate(
        characteristicsFor([driveway({ selectedAddOnIds: ["does-not-exist"] })]),
        baseRules,
      ),
    ).toThrow(/unknown add-on/);
  });

  it("throws when no pricing rate is configured for a service area's serviceType", () => {
    const incompleteRules: PressureWashingPricingRules = {
      ...baseRules,
      serviceRates: baseRules.serviceRates.filter((r) => r.serviceType !== "driveway"),
    };

    expect(() => calculatePressureWashingEstimate(characteristicsFor([driveway()]), incompleteRules)).toThrow(
      /No pricing rate configured/,
    );
  });

  it("throws when given no service areas at all", () => {
    expect(() => calculatePressureWashingEstimate(characteristicsFor([]), baseRules)).toThrow(
      /at least one service area/,
    );
  });
});
