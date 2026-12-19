// @ts-check

/**
 * Build your own bonus package: the credit rules.
 *
 * Pure, no imports. This file is shared VERBATIM by
 *   - fathersdayfunction/extensions/bonus-credits/src/bonus-credits-core.js
 *     (the discount function, which is the authority), and
 *   - iDrinkCoffeecom/app/lib/bonus-credits-core.js (the cart preview).
 * Change it in one place, copy it to the other, and run both test suites.
 *
 * Rules
 *   1. Eligible subtotal = sum of the line subtotals of machines and grinders
 *      (product type on the config list), leaving out gift lines, excluded
 *      tags, subscriptions and gift cards.
 *   2. Credits = the highest tier whose `min` the eligible subtotal reaches.
 *   3. A gift line is a cart line carrying the `_bonus_gift` attribute whose
 *      variant is in the catalogue. Gift lines are walked in a fixed order
 *      (variant id, then line id, so the function and the storefront agree
 *      whatever order each receives the cart in) and each unit is free while
 *      its credit cost still fits the budget. Units
 *      that do not fit are "over budget": not free, and the storefront removes
 *      them.
 *   4. A line with the gift attribute never earns credits, whatever it is.
 *
 * Config (JSON, one source written by the setup script):
 *   {
 *     "handle": "boxing-week-your-way",
 *     "countries": ["CA"],
 *     "eligibleProductTypes": ["Espresso Machines", "Grinders"],
 *     "excludedTags": [],
 *     "tiers": [{ "min": 500, "credits": 1 }, ...],
 *     "gifts": [{ "variantId": "gid://shopify/ProductVariant/1", "credits": 2,
 *                 "category": "Coffee", "label": "Heritage Blend" }, ...],
 *     "categories": ["Coffee", ...],   // display order of the picker sections
 *     "previewKey": "secret"   // optional; when set, only carts carrying
 *                              // the `_bonus_preview` attribute with this value
 *   }
 *
 * @typedef {{ min: number, credits: number }} Tier
 * @typedef {{ variantId: string, credits: number, category: string, label: string }} Gift
 * @typedef {{
 *   handle: string, countries: string[], eligibleProductTypes: string[],
 *   excludedTags: string[], tiers: Tier[], gifts: Gift[], categories: string[], previewKey: string | null
 * }} Config
 * @typedef {{
 *   id: string, quantity: number, variantId: string | null,
 *   productType: string | null, subtotal: number,
 *   giftMarker: boolean, excluded: boolean
 * }} Line
 */

export const GIFT_ATTRIBUTE = "_bonus_gift";
export const PREVIEW_ATTRIBUTE = "_bonus_preview";
export const CONFIG_NAMESPACE = "bonus-credits";
export const CONFIG_KEY = "function-configuration";

/**
 * @param {unknown} raw JSON string or already-parsed object
 * @returns {Config | null} null when the config is missing or unusable
 */
export function parseConfig(raw) {
  if (!raw) return null;
  /** @type {any} */
  let c = raw;
  if (typeof raw === "string") {
    try {
      c = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;

  const strings = (/** @type {unknown} */ v) =>
    Array.isArray(v) ? v.filter((s) => typeof s === "string" && s.length > 0) : [];

  const tiers = (Array.isArray(c.tiers) ? c.tiers : [])
    .map((/** @type {any} */ t) => ({ min: Number(t?.min), credits: Math.floor(Number(t?.credits)) }))
    .filter((/** @type {Tier} */ t) => Number.isFinite(t.min) && t.min > 0 && Number.isFinite(t.credits) && t.credits > 0)
    .sort((/** @type {Tier} */ a, /** @type {Tier} */ b) => a.min - b.min);

  const seen = new Set();
  const gifts = (Array.isArray(c.gifts) ? c.gifts : [])
    .map((/** @type {any} */ g) => ({
      variantId: String(g?.variantId || ""),
      credits: Math.floor(Number(g?.credits)),
      // Display only (the storefront picker groups by category); the rules ignore both.
      category: typeof g?.category === "string" ? g.category : "",
      label: typeof g?.label === "string" ? g.label : "",
    }))
    .filter((/** @type {Gift} */ g) => {
      if (!g.variantId.startsWith("gid://shopify/ProductVariant/")) return false;
      if (!Number.isFinite(g.credits) || g.credits <= 0) return false; // never free without a cost
      if (seen.has(g.variantId)) return false;
      seen.add(g.variantId);
      return true;
    });

  const eligibleProductTypes = strings(c.eligibleProductTypes);
  if (tiers.length === 0 || gifts.length === 0 || eligibleProductTypes.length === 0) return null;

  return {
    handle: typeof c.handle === "string" && c.handle ? c.handle : "bonus-credits",
    countries: strings(c.countries).map((s) => s.toUpperCase()),
    eligibleProductTypes,
    excludedTags: strings(c.excludedTags),
    tiers,
    gifts,
    categories: strings(c.categories),
    previewKey: typeof c.previewKey === "string" && c.previewKey ? c.previewKey : null,
  };
}

/**
 * Is the offer on for this cart at all?
 * @param {Config | null} config
 * @param {{ country?: string | null, previewValue?: string | null }} context
 */
export function offerApplies(config, context) {
  if (!config) return false;
  const country = String(context?.country || "").toUpperCase();
  // An empty country list means nowhere, not everywhere.
  if (!config.countries.includes(country)) return false;
  if (config.previewKey && context?.previewValue !== config.previewKey) return false;
  return true;
}

/**
 * @param {number} subtotal
 * @param {Tier[]} tiers sorted ascending by min
 */
export function creditsForSubtotal(subtotal, tiers) {
  let credits = 0;
  for (const tier of tiers) {
    // Round to cents so 1499.999999 from float sums does not miss a tier.
    if (Math.round(subtotal * 100) >= Math.round(tier.min * 100)) credits = tier.credits;
  }
  return credits;
}

/**
 * The tier after the current one, for "spend $X more" nudges.
 * @param {number} subtotal
 * @param {Tier[]} tiers
 * @returns {{ min: number, credits: number, shortBy: number } | null}
 */
export function nextTier(subtotal, tiers) {
  for (const tier of tiers) {
    if (Math.round(subtotal * 100) < Math.round(tier.min * 100)) {
      return { ...tier, shortBy: Math.round((tier.min - subtotal) * 100) / 100 };
    }
  }
  return null;
}

/**
 * @param {Line[]} lines
 * @param {Config} config
 */
export function evaluateCredits(lines, config) {
  const cost = new Map(config.gifts.map((g) => [g.variantId, g.credits]));
  const types = new Set(config.eligibleProductTypes.map((t) => t.toLowerCase()));

  let eligibleSubtotal = 0;
  for (const line of lines) {
    if (line.giftMarker || line.excluded) continue;
    if (!line.productType || !types.has(line.productType.toLowerCase())) continue;
    if (Number.isFinite(line.subtotal) && line.subtotal > 0) eligibleSubtotal += line.subtotal;
  }
  eligibleSubtotal = Math.round(eligibleSubtotal * 100) / 100;

  const credits = creditsForSubtotal(eligibleSubtotal, config.tiers);
  let remaining = credits;

  /** @type {{ id: string, variantId: string, quantity: number, creditsEach: number }[]} */
  const free = [];
  /** @type {{ id: string, variantId: string | null, quantity: number, keep: number }[]} */
  const overBudget = [];

  const giftLines = lines
    .filter((line) => line.giftMarker)
    .sort((a, b) => {
      const va = a.variantId || "";
      const vb = b.variantId || "";
      if (va !== vb) return va < vb ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  for (const line of giftLines) {
    const quantity = Math.max(0, Math.floor(line.quantity));
    const each = line.variantId ? cost.get(line.variantId) : undefined;
    if (!each) {
      // Marked as a gift but not in the catalogue: never free.
      if (quantity > 0) overBudget.push({ id: line.id, variantId: line.variantId, quantity, keep: 0 });
      continue;
    }
    const units = Math.min(quantity, Math.floor(remaining / each));
    if (units > 0) {
      free.push({ id: line.id, variantId: /** @type {string} */ (line.variantId), quantity: units, creditsEach: each });
      remaining -= units * each;
    }
    if (units < quantity) {
      overBudget.push({ id: line.id, variantId: line.variantId, quantity: quantity - units, keep: units });
    }
  }

  return {
    eligibleSubtotal,
    credits,
    spent: credits - remaining,
    remaining,
    free,
    overBudget,
    next: nextTier(eligibleSubtotal, config.tiers),
  };
}
