import { describe, expect, it } from "vitest";
import type {
  PressureWashingCharacteristics,
  PressureWashingPricingRules,
  PressureWashingServiceArea,
  PressureWashingSizingInput,
} from "@tallyvis/types";
import { calculatePressureWashingEstimate } from "../pressureWashing";

const baseRules: PressureWashingPricingRules = {
  vertical: "pressure-washing",
  serviceRates: [
    {
      serviceType: "driveway",
      pricePerSquareFoot: 0.2,
      sizeCategories: [
        { id: "small", label: "Small (1-2 cars)", price: 120 },
        { id: "large", label: "Large (3+ cars)", price: 220 },
      ],
      minimumCharge: 100,
      defaultWashMethod: "pressure",
      softWashSurcharge: 0,
    },
    { serviceType: "sidewalk", pricePerSquareFoot: 0.15, sizeCategories: [], minimumCharge: 60, defaultWashMethod: "pressure", softWashSurcharge: 0 },
    { serviceType: "patio", pricePerSquareFoot: 0.25, sizeCategories: [], minimumCharge: 100, defaultWashMethod: "pressure", softWashSurcharge: 0 },
    { serviceType: "pool-deck", pricePerSquareFoot: 0.3, sizeCategories: [], minimumCharge: 120, defaultWashMethod: "pressure", softWashSurcharge: 0 },
    { serviceType: "house-exterior", pricePerSquareFoot: 0.18, sizeCategories: [], minimumCharge: 200, defaultWashMethod: "soft", softWashSurcharge: 75 },
    { serviceType: "fence", pricePerSquareFoot: 0.1, sizeCategories: [{ id: "standard", label: "Standard fence", price: 90 }], minimumCharge: 75, defaultWashMethod: "soft", softWashSurcharge: 50 },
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
    { id: "rust-treatment", label: "Rust stain treatment", price: 40, enabled: true, applicableServiceTypes: ["driveway", "patio", "pool-deck"] },
    { id: "furniture-relocation", label: "Furniture relocation", price: 25, enabled: true, applicableServiceTypes: ["patio", "pool-deck"] },
    { id: "legacy-addon", label: "Retired add-on", price: 10, enabled: false, applicableServiceTypes: ["driveway"] },
  ],
  minimumJobPrice: 150,
  travelFee: 25,
};

function measured(squareFootage: number): PressureWashingSizingInput {
  return { method: "measured", squareFootage, measurementSource: "customer-entered" };
}

function sizeCategory(
  sizeCategoryId: string,
  categorySource: "customer-selected" | "customer-confirmed-ai-suggestion" = "customer-selected",
): PressureWashingSizingInput {
  return { method: "size-category", sizeCategoryId, categorySource };
}

function driveway(overrides: Partial<PressureWashingServiceArea> = {}): PressureWashingServiceArea {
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

function characteristicsFor(areas: PressureWashingServiceArea[]): PressureWashingCharacteristics {
  return { vertical: "pressure-washing", serviceAreas: areas, stories: 1, estimatedLaborHours: 2 };
}

describe("calculatePressureWashingEstimate", () => {
  describe("approved service categories", () => {
    it.each([
      ["driveway", 600] as const,
      ["sidewalk", 400] as const,
      ["patio", 300] as const,
      ["pool-deck", 500] as const,
      ["fence", 200] as const,
    ])("prices a %s by measured square footage", (serviceType, squareFootage) => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ serviceType, sizing: measured(squareFootage) })]),
        baseRules,
      );
      expect(estimate.total).toBeGreaterThan(0);
    });

    it("prices a soft-washed house exterior", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({
            serviceType: "house-exterior",
            surfaceMaterial: "vinyl-siding",
            washMethod: "soft",
            sizing: measured(1500),
          }),
        ]),
        baseRules,
      );
      // 1500 * 0.18 = 270 (vinyl-siding multiplier 1) + soft wash surcharge 75 + travel 25 = 370
      expect(estimate.total).toBe(370);
    });
  });

  describe("sizing inputs — measured vs. size-category are distinct", () => {
    it("prices by measured square footage", () => {
      const estimate = calculatePressureWashingEstimate(characteristicsFor([driveway()]), baseRules);
      // 600 * 0.20 = 120, above the $100 minimum, + travel 25 = 145, below $150 job minimum -> 150
      expect(estimate.total).toBe(150);
    });

    it("prices by a business-configured flat size category, with no measurement required", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: sizeCategory("large") })]),
        baseRules,
      );
      // $220 flat (large category), + travel 25 = 245
      expect(estimate.total).toBe(245);
      expect(estimate.lineItems.some((item) => item.label.includes("Large (3+ cars)"))).toBe(true);
    });

    it("lets a customer who does not know physical dimensions still get an estimate via size category", () => {
      // No squareFootage anywhere in this input — only a business-defined category id.
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: sizeCategory("small") })]),
        baseRules,
      );
      expect(estimate.total).toBeGreaterThan(0);
    });

    it("records AI-suggested-then-confirmed size categories distinctly from customer-selected ones, with identical pricing", () => {
      const customerSelected = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: sizeCategory("small", "customer-selected") })]),
        baseRules,
      );
      const aiConfirmed = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: sizeCategory("small", "customer-confirmed-ai-suggestion") })]),
        baseRules,
      );
      expect(customerSelected.total).toBe(aiConfirmed.total);
    });

    it("throws when a measured sizing input is given for a service type with no per-square-foot rate configured", () => {
      const rulesWithoutPerSqFt: PressureWashingPricingRules = {
        ...baseRules,
        serviceRates: baseRules.serviceRates.map((r) =>
          r.serviceType === "fence" ? { ...r, pricePerSquareFoot: undefined } : r,
        ),
      };
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ serviceType: "fence", sizing: measured(200) })]),
          rulesWithoutPerSqFt,
        ),
      ).toThrow(/not configured for measured/);
    });

    it("throws when a size-category sizing input references an unknown category id", () => {
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ sizing: sizeCategory("extra-large") })]),
          baseRules,
        ),
      ).toThrow(/unknown size category/);
    });
  });

  describe("multipliers (material, condition, accessibility)", () => {
    it("applies surface material and condition multipliers multiplicatively", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ surfaceMaterial: "pavers", condition: "poor", sizing: measured(1000) })]),
        baseRules,
      );
      // 1000 * 0.20 = 200, * 1.2 (pavers) * 1.35 (poor) = 324, + travel 25 = 349
      expect(estimate.total).toBe(349);
    });

    it("applies the accessibility (difficulty) multiplier", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ accessibility: "moderate", sizing: measured(1000) })]),
        baseRules,
      );
      // 1000 * 0.20 = 200 * 1.15 = 230, + travel 25 = 255
      expect(estimate.total).toBe(255);
    });

    it("applies multipliers to a size-category base price the same way as a measured base price", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ surfaceMaterial: "pavers", sizing: sizeCategory("small") })]),
        baseRules,
      );
      // 120 (small) * 1.2 (pavers) = 144, + travel 25 = 169
      expect(estimate.total).toBe(169);
    });
  });

  describe("minimums (per-service and job-wide)", () => {
    it("enforces the per-service minimum charge before the job-wide minimum", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: measured(50) })]),
        baseRules,
      );
      // 50 * 0.20 = 10, below the $100 driveway minimum -> 100, + travel 25 = 125, below $150 job minimum -> 150
      expect(estimate.total).toBe(150);
      expect(estimate.lineItems.some((item) => item.label.includes("Minimum job price"))).toBe(true);
    });

    it("does not apply the job-wide minimum when the subtotal already clears it", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: measured(5000) })]),
        baseRules,
      );
      expect(estimate.lineItems.some((item) => item.label.includes("Minimum job price"))).toBe(false);
    });
  });

  describe("cleaning method pricing", () => {
    it("adds a soft-wash surcharge only for areas using the soft-wash method", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({ serviceType: "fence", surfaceMaterial: "chain-link", washMethod: "soft", sizing: measured(200) }),
        ]),
        baseRules,
      );
      expect(estimate.lineItems.some((item) => item.label.startsWith("Soft wash surcharge"))).toBe(true);
    });

    it("never adds a soft-wash surcharge for a pressure-washed area", () => {
      const estimate = calculatePressureWashingEstimate(characteristicsFor([driveway({ sizing: measured(1000) })]), baseRules);
      expect(estimate.lineItems.some((item) => item.label.startsWith("Soft wash surcharge"))).toBe(false);
    });
  });

  describe("multi-service estimates", () => {
    it("prices multiple service areas together in one estimate", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({ sizing: measured(1000) }),
          driveway({ id: "area-2", serviceType: "patio", surfaceMaterial: "pavers", sizing: measured(400) }),
        ]),
        baseRules,
      );
      // driveway: 1000*0.20=200, patio: 400*0.25*1.2(pavers)=120, sum 320 + travel 25 = 345
      expect(estimate.total).toBe(345);
      expect(
        estimate.lineItems.filter((item) => item.label.startsWith("Driveway") || item.label.startsWith("Patio")),
      ).toHaveLength(2);
    });

    it("mixes measured and size-category sizing across areas in the same estimate", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({ sizing: sizeCategory("small") }),
          driveway({ id: "area-2", serviceType: "fence", surfaceMaterial: "wood-decking", sizing: measured(100) }),
        ]),
        baseRules,
      );
      // driveway: 120 (small), fence: 100*0.10*1.1(wood-decking)=11 -> below $75 min -> 75, sum 195 + travel 25 = 220
      expect(estimate.total).toBe(220);
    });
  });

  describe("add-ons", () => {
    it("adds a selected, enabled, applicable add-on as its own line item", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: measured(1000), selectedAddOnIds: ["rust-treatment"] })]),
        baseRules,
      );
      // 1000*0.20=200 + addon 40 + travel 25 = 265
      expect(estimate.total).toBe(265);
      expect(estimate.lineItems.some((item) => item.label.startsWith("Rust stain treatment"))).toBe(true);
    });

    it("charges a duplicated add-on selection exactly once (no double charging)", () => {
      const once = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: measured(1000), selectedAddOnIds: ["rust-treatment"] })]),
        baseRules,
      );
      const duplicated = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({ sizing: measured(1000), selectedAddOnIds: ["rust-treatment", "rust-treatment", "rust-treatment"] }),
        ]),
        baseRules,
      );
      expect(duplicated.total).toBe(once.total);
      expect(duplicated.lineItems.filter((item) => item.label.startsWith("Rust stain treatment"))).toHaveLength(1);
    });

    it("throws when a service area references an unknown add-on", () => {
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ selectedAddOnIds: ["does-not-exist"] })]),
          baseRules,
        ),
      ).toThrow(/unknown add-on/);
    });

    it("throws when a service area selects a disabled add-on", () => {
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ selectedAddOnIds: ["legacy-addon"] })]),
          baseRules,
        ),
      ).toThrow(/disabled/);
    });

    it("throws when a service area selects an add-on not applicable to its service type", () => {
      // furniture-relocation is only applicable to patio/pool-deck, not driveway
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ selectedAddOnIds: ["furniture-relocation"] })]),
          baseRules,
        ),
      ).toThrow(/not applicable/);
    });
  });

  describe("invalid configurations", () => {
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

    it("throws on an invalid (negative) measured square footage", () => {
      expect(() => calculatePressureWashingEstimate(characteristicsFor([driveway({ sizing: measured(-10) })]), baseRules)).toThrow(
        /squareFootage/,
      );
    });
  });

  // Adversarial review (post-approval, pre-integration audit): each test
  // below reproduces a defect confirmed against the pre-fix code before
  // `assertSaneInputs` was hardened — see the review report for details.
  describe("adversarial review regressions", () => {
    it("throws instead of silently producing a NaN total when pricePerSquareFoot is NaN", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        serviceRates: baseRules.serviceRates.map((r) =>
          r.serviceType === "driveway" ? { ...r, pricePerSquareFoot: Number.NaN } : r,
        ),
      };
      expect(() => calculatePressureWashingEstimate(characteristicsFor([driveway()]), corruptRules)).toThrow(
        /pricePerSquareFoot/,
      );
    });

    it("throws instead of silently producing an Infinity total when pricePerSquareFoot is Infinity", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        serviceRates: baseRules.serviceRates.map((r) =>
          r.serviceType === "driveway" ? { ...r, pricePerSquareFoot: Number.POSITIVE_INFINITY } : r,
        ),
      };
      expect(() => calculatePressureWashingEstimate(characteristicsFor([driveway()]), corruptRules)).toThrow(
        /pricePerSquareFoot/,
      );
    });

    it("rejects a negative minimumCharge instead of silently ignoring it", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        serviceRates: baseRules.serviceRates.map((r) =>
          r.serviceType === "driveway" ? { ...r, minimumCharge: -500 } : r,
        ),
      };
      expect(() => calculatePressureWashingEstimate(characteristicsFor([driveway()]), corruptRules)).toThrow(
        /minimumCharge/,
      );
    });

    it("rejects a negative softWashSurcharge", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        serviceRates: baseRules.serviceRates.map((r) =>
          r.serviceType === "house-exterior" ? { ...r, softWashSurcharge: -50 } : r,
        ),
      };
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ serviceType: "house-exterior", washMethod: "soft", sizing: measured(1000) })]),
          corruptRules,
        ),
      ).toThrow(/softWashSurcharge/);
    });

    it("rejects a negative size category price", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        serviceRates: baseRules.serviceRates.map((r) =>
          r.serviceType === "driveway"
            ? { ...r, sizeCategories: r.sizeCategories.map((c) => (c.id === "small" ? { ...c, price: -1 } : c)) }
            : r,
        ),
      };
      expect(() =>
        calculatePressureWashingEstimate(characteristicsFor([driveway({ sizing: sizeCategory("small") })]), corruptRules),
      ).toThrow(/price/);
    });

    it("rejects a zero or negative surface material multiplier", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        surfaceMaterialMultipliers: { ...baseRules.surfaceMaterialMultipliers, concrete: 0 },
      };
      expect(() => calculatePressureWashingEstimate(characteristicsFor([driveway()]), corruptRules)).toThrow(
        /surface material multiplier/i,
      );
    });

    it("rejects a negative add-on price", () => {
      const corruptRules: PressureWashingPricingRules = {
        ...baseRules,
        addOns: baseRules.addOns.map((a) => (a.id === "rust-treatment" ? { ...a, price: -40 } : a)),
      };
      expect(() =>
        calculatePressureWashingEstimate(
          characteristicsFor([driveway({ selectedAddOnIds: ["rust-treatment"] })]),
          corruptRules,
        ),
      ).toThrow(/add-on/i);
    });

    it("throws a clear, named error — not a raw TypeError — when a service area's sizing is missing", () => {
      const malformed = driveway();
      // @ts-expect-error — deliberately malformed to simulate corrupt/untyped input
      malformed.sizing = undefined;
      expect(() => calculatePressureWashingEstimate(characteristicsFor([malformed]), baseRules)).toThrow(
        /sizing is missing or malformed/,
      );
    });

    it("throws a clear error naming the bad value when sizing.method is unrecognized, rather than silently falling through", () => {
      const malformed = driveway();
      // @ts-expect-error — deliberately malformed to simulate corrupt/untyped input
      malformed.sizing = { method: "ai-measured-unconfirmed" };
      expect(() => calculatePressureWashingEstimate(characteristicsFor([malformed]), baseRules)).toThrow(
        /sizing\.method must be "measured" or "size-category"/,
      );
    });

    it("rounds the travel fee line item like every other line item", () => {
      const rules: PressureWashingPricingRules = { ...baseRules, travelFee: 24.999999997, minimumJobPrice: 0 };
      const estimate = calculatePressureWashingEstimate(characteristicsFor([driveway({ sizing: measured(5000) })]), rules);
      const travelLine = estimate.lineItems.find((item) => item.label.includes("Travel"));
      expect(travelLine?.amount).toBe(25);
    });

    it("charges the same add-on applied to two different areas twice, not once (not an unintended-double-charge false positive)", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({ sizing: measured(1000), selectedAddOnIds: ["rust-treatment"] }),
          driveway({ id: "area-2", serviceType: "patio", sizing: measured(1000), selectedAddOnIds: ["rust-treatment"] }),
        ]),
        baseRules,
      );
      expect(estimate.lineItems.filter((item) => item.label.startsWith("Rust stain treatment"))).toHaveLength(2);
    });

    it("prices two distinct service areas with identical characteristics as two separate charges (duplicate content is not deduplicated the way duplicate add-on ids are)", () => {
      const single = calculatePressureWashingEstimate(characteristicsFor([driveway({ sizing: measured(1000) })]), baseRules);
      const two = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ sizing: measured(1000) }), driveway({ id: "area-2", sizing: measured(1000) })]),
        baseRules,
      );
      // Two genuinely separate driveways of the same size must cost roughly
      // double, not be collapsed into one charge — unlike add-on ids, two
      // service areas can legitimately represent two different real-world
      // surfaces even with identical characteristics.
      expect(two.total).toBeGreaterThan(single.total);
    });
  });

  describe("rounding and monetary precision", () => {
    it("never produces a total with sub-cent precision, even with fractional multipliers", () => {
      const fractionalRules: PressureWashingPricingRules = {
        ...baseRules,
        conditionMultipliers: { good: 1, fair: 1.0333, poor: 1.0777 },
        minimumJobPrice: 0,
        travelFee: 0,
      };
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([driveway({ condition: "fair", sizing: measured(777) })]),
        fractionalRules,
      );
      // 777 * 0.20 = 155.4, * 1.0333 = 160.573..., rounds to 160.57
      expect(estimate.total).toBe(160.57);
      expect(Number.isInteger(estimate.total * 100)).toBe(true);
      for (const item of estimate.lineItems) {
        expect(Number.isInteger(Math.round(item.amount * 100))).toBe(true);
      }
    });

    it("rounds each line item independently so displayed line items sum consistently", () => {
      const estimate = calculatePressureWashingEstimate(
        characteristicsFor([
          driveway({ sizing: measured(333), selectedAddOnIds: ["rust-treatment"] }),
        ]),
        { ...baseRules, travelFee: 0, minimumJobPrice: 0 },
      );
      const sumOfLineItems = estimate.lineItems.reduce((sum, item) => sum + item.amount, 0);
      expect(Math.round(sumOfLineItems * 100) / 100).toBe(estimate.total);
    });
  });

  describe("deterministic behavior", () => {
    it("produces identical output for identical input, called twice", () => {
      const characteristics = characteristicsFor([
        driveway({ sizing: measured(1000), selectedAddOnIds: ["rust-treatment"] }),
        driveway({ id: "area-2", serviceType: "fence", sizing: sizeCategory("standard") }),
      ]);
      const first = calculatePressureWashingEstimate(characteristics, baseRules);
      const second = calculatePressureWashingEstimate(characteristics, baseRules);
      expect(first).toEqual(second);
    });

    it("does not mutate the characteristics or rules it is given", () => {
      const characteristics = characteristicsFor([driveway({ sizing: measured(1000) })]);
      const characteristicsSnapshot = JSON.parse(JSON.stringify(characteristics));
      const rulesSnapshot = JSON.parse(JSON.stringify(baseRules));

      calculatePressureWashingEstimate(characteristics, baseRules);

      expect(characteristics).toEqual(characteristicsSnapshot);
      expect(baseRules).toEqual(rulesSnapshot);
    });
  });
});
