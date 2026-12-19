// node_modules/.pnpm/@shopify+shopify_function@2.0.0_@parcel+watcher@2.4.1_@types+node@20.16.4_graphql-sock@_33defbd1c2901821a69fc5963347b9b7/node_modules/@shopify/shopify_function/run.ts
function run_default(userfunction) {
  try {
    ShopifyFunction;
  } catch (e) {
    throw new Error(
      "ShopifyFunction is not defined. Please rebuild your function using the latest version of Shopify CLI."
    );
  }
  const input_obj = ShopifyFunction.readInput();
  const output_obj = userfunction(input_obj);
  ShopifyFunction.writeOutput(output_obj);
}

// extensions/bonus-credits/src/bonus-credits-core.js
function parseConfig(raw) {
  if (!raw) return null;
  let c = raw;
  if (typeof raw === "string") {
    try {
      c = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const strings = (v) => Array.isArray(v) ? v.filter((s) => typeof s === "string" && s.length > 0) : [];
  const tiers = (Array.isArray(c.tiers) ? c.tiers : []).map((t) => ({ min: Number(t?.min), credits: Math.floor(Number(t?.credits)) })).filter((t) => Number.isFinite(t.min) && t.min > 0 && Number.isFinite(t.credits) && t.credits > 0).sort((a, b) => a.min - b.min);
  const seen = /* @__PURE__ */ new Set();
  const gifts = (Array.isArray(c.gifts) ? c.gifts : []).map((g) => ({
    variantId: String(g?.variantId || ""),
    credits: Math.floor(Number(g?.credits)),
    // Display only (the storefront picker groups by category); the rules ignore both.
    category: typeof g?.category === "string" ? g.category : "",
    label: typeof g?.label === "string" ? g.label : ""
  })).filter((g) => {
    if (!g.variantId.startsWith("gid://shopify/ProductVariant/")) return false;
    if (!Number.isFinite(g.credits) || g.credits <= 0) return false;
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
    previewKey: typeof c.previewKey === "string" && c.previewKey ? c.previewKey : null
  };
}
function offerApplies(config, context) {
  if (!config) return false;
  const country = String(context?.country || "").toUpperCase();
  if (!config.countries.includes(country)) return false;
  if (config.previewKey && context?.previewValue !== config.previewKey) return false;
  return true;
}
function creditsForSubtotal(subtotal, tiers) {
  let credits = 0;
  for (const tier of tiers) {
    if (Math.round(subtotal * 100) >= Math.round(tier.min * 100)) credits = tier.credits;
  }
  return credits;
}
function nextTier(subtotal, tiers) {
  for (const tier of tiers) {
    if (Math.round(subtotal * 100) < Math.round(tier.min * 100)) {
      return { ...tier, shortBy: Math.round((tier.min - subtotal) * 100) / 100 };
    }
  }
  return null;
}
function evaluateCredits(lines, config) {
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
  const free = [];
  const overBudget = [];
  const giftLines = lines.filter((line) => line.giftMarker).sort((a, b) => {
    const va = a.variantId || "";
    const vb = b.variantId || "";
    if (va !== vb) return va < vb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  for (const line of giftLines) {
    const quantity = Math.max(0, Math.floor(line.quantity));
    const each = line.variantId ? cost.get(line.variantId) : void 0;
    if (!each) {
      if (quantity > 0) overBudget.push({ id: line.id, variantId: line.variantId, quantity, keep: 0 });
      continue;
    }
    const units = Math.min(quantity, Math.floor(remaining / each));
    if (units > 0) {
      free.push({ id: line.id, variantId: (
        /** @type {string} */
        line.variantId
      ), quantity: units, creditsEach: each });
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
    next: nextTier(eligibleSubtotal, config.tiers)
  };
}

// extensions/bonus-credits/src/cart_lines_discounts_generate_run.js
var NO_DISCOUNT = { operations: [] };
var MESSAGE = "Bonus package";
function cartLinesDiscountsGenerateRun(input) {
  try {
    const classes = input?.discount?.discountClasses || [];
    if (!classes.includes("PRODUCT")) return NO_DISCOUNT;
    const config = parseConfig(input?.discount?.metafield?.value);
    const applies = offerApplies(config, {
      country: input?.localization?.country?.isoCode,
      previewValue: input?.cart?.preview?.value
    });
    if (!config || !applies) return NO_DISCOUNT;
    const lines = (input?.cart?.lines || []).map((line) => {
      const variant = line.merchandise?.__typename === "ProductVariant" ? line.merchandise : null;
      const product = variant?.product;
      return {
        id: line.id,
        quantity: line.quantity,
        variantId: variant?.id || null,
        productType: product?.productType || null,
        subtotal: parseFloat(line.cost?.subtotalAmount?.amount),
        giftMarker: Boolean(line.gift?.value),
        excluded: Boolean(
          !variant || product?.hasExcludedTag || product?.isGiftCard || line.sellingPlanAllocation
        )
      };
    });
    const { free } = evaluateCredits(lines, config);
    if (free.length === 0) return NO_DISCOUNT;
    return {
      operations: [
        {
          productDiscountsAdd: {
            selectionStrategy: "ALL",
            candidates: free.map((f) => ({
              targets: [{ cartLine: { id: f.id, quantity: f.quantity } }],
              value: { percentage: { value: "100.0" } },
              message: MESSAGE
            }))
          }
        }
      ]
    };
  } catch {
    return NO_DISCOUNT;
  }
}

// <stdin>
function cartLinesDiscountsGenerateRun2() {
  return run_default(cartLinesDiscountsGenerateRun);
}
export {
  cartLinesDiscountsGenerateRun2 as cartLinesDiscountsGenerateRun
};
