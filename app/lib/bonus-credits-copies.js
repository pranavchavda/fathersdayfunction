// The bonus package config is edited as one object but stored in pieces.
//
//   discount  bonus-credits / function-configuration
//             what the checkout function reads: the rules, the preview key and
//             the gifts as {variantId, credits}. Shopify does not hand a
//             function a metafield over 10,000 bytes; the offer then silently
//             stops making gifts free (Dec 22 2026, with 69 gifts). So nothing
//             the function does not use is stored here.
//   discount  bonus-credits / display-configuration
//             the rest: each gift's category and label, and the section order.
//             The function's input query does not select it, so it has no
//             size limit, and it survives the storefront picker being off.
//   shop      idc / bonus_credits
//             the public storefront copy (written by the route).
//
// The EspressoBot CMS (bash-tools/cms/manage_bonus_package.py) stores the
// same three pieces the same way. Keep the two in step.

export const DISPLAY_KEY = "display-configuration";

/** Stay clear of Shopify's 10,000 byte limit for metafields a function reads. */
export const FUNCTION_CONFIG_MAX_BYTES = 9500;

/** What the function reads: everything but categories, gifts cut to variant + credits. */
export function functionCopy(config) {
  const { categories: _categories, ...rest } = config;
  return {
    ...rest,
    gifts: (config.gifts || []).map(({ variantId, credits }) => ({ variantId, credits })),
  };
}

/** What the function does not need. */
export function displayCopy(config) {
  return {
    categories: [...(config.categories || [])],
    gifts: (config.gifts || []).map(({ variantId, category, label }) => ({
      variantId,
      category: category || "",
      label: label || "",
    })),
  };
}

/**
 * The stored function copy with categories and labels put back from `display`
 * (the display metafield, or the storefront copy for an offer saved before
 * that metafield existed). Gifts keep any label they already carry.
 */
export function withDisplay(stored, display) {
  if (!stored || typeof stored !== "object" || !display || typeof display !== "object") return stored;
  const byId = new Map(
    (Array.isArray(display.gifts) ? display.gifts : [])
      .filter((g) => g && typeof g === "object")
      .map((g) => [g.variantId, g])
  );
  const merged = { ...stored };
  if (Array.isArray(stored.gifts)) {
    merged.gifts = stored.gifts.map((gift) => {
      if (!gift || typeof gift !== "object") return gift;
      const source = byId.get(gift.variantId) || {};
      const full = { ...gift };
      for (const key of ["category", "label"]) {
        if (!full[key] && typeof source[key] === "string") full[key] = source[key];
      }
      return full;
    });
  }
  if (!(Array.isArray(merged.categories) && merged.categories.length) && Array.isArray(display.categories)) {
    merged.categories = display.categories;
  }
  return merged;
}

/** { value, bytes, error }: the JSON to store for the function, or why it cannot be stored. */
export function functionConfigValue(config) {
  const value = JSON.stringify(functionCopy(config));
  const bytes = new TextEncoder().encode(value).length;
  if (bytes <= FUNCTION_CONFIG_MAX_BYTES) return { value, bytes, error: null };
  const perGift = Math.max(1, Math.floor(bytes / Math.max(1, (config.gifts || []).length)));
  const over = Math.ceil((bytes - FUNCTION_CONFIG_MAX_BYTES) / perGift);
  return {
    value,
    bytes,
    error:
      `The gift list is too long for the checkout function: ${bytes.toLocaleString("en-CA")} bytes, and Shopify ` +
      `stops applying the offer above ${FUNCTION_CONFIG_MAX_BYTES.toLocaleString("en-CA")}. ` +
      `Remove about ${over} gift${over === 1 ? "" : "s"}.`,
  };
}
