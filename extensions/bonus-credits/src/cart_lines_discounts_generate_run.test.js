import { describe, it, expect } from "vitest";
import { cartLinesDiscountsGenerateRun } from "./cart_lines_discounts_generate_run";
import { creditsForSubtotal, evaluateCredits, parseConfig } from "./bonus-credits-core";

const V = (n) => `gid://shopify/ProductVariant/${n}`;
const CONFIG = {
  handle: "boxing-week-your-way",
  countries: ["CA"],
  eligibleProductTypes: ["Espresso Machines", "Grinders"],
  excludedTags: [],
  tiers: [
    { min: 500, credits: 1 },
    { min: 1000, credits: 3 },
    { min: 1500, credits: 5 },
    { min: 2000, credits: 8 },
    { min: 3000, credits: 14 },
    { min: 4500, credits: 18 },
  ],
  gifts: [
    { variantId: V(1), credits: 1 }, // Essential Espresso
    { variantId: V(2), credits: 2 }, // Heritage Espresso
    { variantId: V(3), credits: 3 }, // KC230
    { variantId: V(12), credits: 12 }, // Zero 55s
  ],
};

let n = 0;
const line = (variant, type, amount, { quantity = 1, gift = false, excluded = false, plan = false } = {}) => ({
  id: `gid://shopify/CartLine/${++n}`,
  quantity,
  gift: gift ? { value: "boxing-week-your-way" } : null,
  cost: { subtotalAmount: { amount: String(amount) } },
  sellingPlanAllocation: plan ? { __typename: "SellingPlanAllocation" } : null,
  merchandise: {
    __typename: "ProductVariant",
    id: V(variant),
    product: { productType: type, isGiftCard: false, hasExcludedTag: excluded },
  },
});
const machine = (amount, o) => line(100, "Espresso Machines", amount, o);
const grinder = (amount, o) => line(200, "Grinders", amount, o);
const gift = (variant, quantity = 1) => line(variant, variant === 12 ? "Grinders" : "Fresh Coffee", 20 * quantity, { quantity, gift: true });

const input = (lines, { config = CONFIG, country = "CA", preview = null, classes = ["PRODUCT"] } = {}) => ({
  localization: { country: { isoCode: country } },
  cart: { preview: preview ? { value: preview } : null, lines },
  discount: {
    discountClasses: classes,
    metafield: config === null ? null : { value: typeof config === "string" ? config : JSON.stringify(config) },
  },
});
const freed = (result) =>
  (result.operations[0]?.productDiscountsAdd?.candidates || []).map((c) => [
    c.targets[0].cartLine.id,
    c.targets[0].cartLine.quantity,
    c.value.percentage.value,
  ]);

describe("tiers", () => {
  const { tiers } = parseConfig(CONFIG);
  it.each([
    [0, 0], [499.99, 0], [500, 1], [999.99, 1], [1000, 3], [1499.99, 3], [1500, 5],
    [1999.99, 5], [2000, 8], [2999.99, 8], [3000, 14], [4499.99, 14], [4500, 18], [20000, 18],
  ])("$%s of machines and grinders earns %s", (subtotal, credits) => {
    expect(creditsForSubtotal(subtotal, tiers)).toBe(credits);
  });
});

describe("bonus credits function", () => {
  it("frees picks that fit the budget", () => {
    const g1 = gift(3);
    const g2 = gift(2, 2);
    const g3 = gift(1);
    const result = cartLinesDiscountsGenerateRun(input([machine(2000), g1, g2, g3])); // 8 credits, 3+4+1
    expect(freed(result)).toEqual([[g3.id, 1, "100.0"], [g2.id, 2, "100.0"], [g1.id, 1, "100.0"]]);
  });

  it("caps at the budget, part of a line when needed", () => {
    const g1 = gift(2, 3); // walked second: 3 credits left of 5 -> 1 unit
    const g2 = gift(1, 2); // lower variant id, walked first: 2 units
    const result = cartLinesDiscountsGenerateRun(input([machine(1500), g1, g2]));
    expect(freed(result)).toEqual([[g2.id, 2, "100.0"], [g1.id, 1, "100.0"]]);
    const flipped = cartLinesDiscountsGenerateRun(input([g2, machine(1500), g1]));
    expect(freed(flipped)).toEqual([[g2.id, 2, "100.0"], [g1.id, 1, "100.0"]]);
  });

  it("sums machines and grinders, then reads the tier once", () => {
    const hero = gift(12);
    const result = cartLinesDiscountsGenerateRun(input([machine(2000), grinder(1000), hero])); // 3000 -> 14
    expect(freed(result)).toEqual([[hero.id, 1, "100.0"]]);
    const two = evaluateCredits(
      [
        { id: "a", quantity: 2, variantId: V(200), productType: "Grinders", subtotal: 1000, giftMarker: false, excluded: false },
      ],
      parseConfig(CONFIG)
    );
    expect(two.credits).toBe(3);
  });

  it("ignores accessories, coffee, subscriptions and excluded tags when earning", () => {
    const g = gift(2);
    const lines = [
      grinder(450),
      line(300, "Accessories", 1000),
      line(301, "Fresh Coffee", 500, { plan: true }),
      machine(3000, { excluded: true }),
      grinder(900, { plan: true }),
      g,
    ];
    expect(cartLinesDiscountsGenerateRun(input(lines)).operations).toEqual([]);
  });

  it("a gift-marked grinder never earns credits", () => {
    const hero = gift(12); // typed Grinders, subtotal ignored
    const lines = [machine(2990), hero]; // 8 credits; would be 14 if the gift counted
    expect(cartLinesDiscountsGenerateRun(input(lines)).operations).toEqual([]);
  });

  it("the marker on a product outside the catalogue grants nothing", () => {
    const sneaky = machine(5000, { gift: true });
    const result = cartLinesDiscountsGenerateRun(input([machine(5000), sneaky]));
    expect(result.operations).toEqual([]);
  });

  it("catalogue items without the marker stay paid", () => {
    const paid = line(2, "Fresh Coffee", 22);
    expect(cartLinesDiscountsGenerateRun(input([machine(2000), paid])).operations).toEqual([]);
  });

  it("is Canada only", () => {
    const nowhere = { ...CONFIG, countries: [] };
    expect(cartLinesDiscountsGenerateRun(input([machine(2000), gift(2)], { config: nowhere })).operations).toEqual([]);
    expect(cartLinesDiscountsGenerateRun(input([machine(2000), gift(2)], { country: "US" })).operations).toEqual([]);
  });

  it("preview key gates the whole offer", () => {
    const config = { ...CONFIG, previewKey: "s3cret" };
    const lines = () => [machine(2000), gift(2)];
    expect(cartLinesDiscountsGenerateRun(input(lines(), { config })).operations).toEqual([]);
    expect(cartLinesDiscountsGenerateRun(input(lines(), { config, preview: "wrong" })).operations).toEqual([]);
    expect(freed(cartLinesDiscountsGenerateRun(input(lines(), { config, preview: "s3cret" })))).toHaveLength(1);
  });

  it("returns no operations on bad config or odd input, never throws", () => {
    for (const config of [null, "", "{", "[]", JSON.stringify({ ...CONFIG, tiers: [] }), JSON.stringify({ ...CONFIG, gifts: [{ variantId: V(1), credits: 0 }] })]) {
      expect(cartLinesDiscountsGenerateRun(input([machine(2000), gift(1)], { config })).operations).toEqual([]);
    }
    expect(cartLinesDiscountsGenerateRun({}).operations).toEqual([]);
    expect(cartLinesDiscountsGenerateRun(null).operations).toEqual([]);
    expect(cartLinesDiscountsGenerateRun(input([machine(2000), gift(1)], { classes: ["ORDER"] })).operations).toEqual([]);
    expect(
      cartLinesDiscountsGenerateRun(input([{ id: "x", quantity: 1, merchandise: { __typename: "CustomProduct" } }, gift(1)])).operations
    ).toEqual([]);
  });
});
