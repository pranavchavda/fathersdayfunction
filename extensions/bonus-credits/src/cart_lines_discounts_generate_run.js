// @ts-check

/**
 * Build your own bonus package (Discount Function API).
 *
 * The cart earns credits from the subtotal of its machines and grinders; lines
 * the storefront picker added (attribute `_bonus_gift`) become free while their
 * credit cost fits the budget. The attribute alone grants nothing: this
 * function recounts the credits and caps what is freed. The rules live in
 * `bonus-credits-core.js`, shared with the storefront.
 *
 * Config: discount metafield `bonus-credits.function-configuration` (JSON, see
 * the core file). The same metafield feeds the `$excludedTags` input variable.
 *
 * Never throws: a bad config or an odd cart returns no operations.
 *
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunInput} Input
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} Result
 */

import { evaluateCredits, offerApplies, parseConfig } from "./bonus-credits-core";

/** @type {Result} */
const NO_DISCOUNT = { operations: [] };

export const MESSAGE = "Bonus package";

/**
 * @param {Input} input
 * @returns {Result}
 */
export function cartLinesDiscountsGenerateRun(input) {
  try {
    const classes = input?.discount?.discountClasses || [];
    if (!classes.includes("PRODUCT")) return NO_DISCOUNT;

    const config = parseConfig(input?.discount?.metafield?.value);
    const applies = offerApplies(config, {
      country: input?.localization?.country?.isoCode,
      previewValue: input?.cart?.preview?.value,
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
        ),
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
              message: MESSAGE,
            })),
          },
        },
      ],
    };
  } catch {
    return NO_DISCOUNT;
  }
}
