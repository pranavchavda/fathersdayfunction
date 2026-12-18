/**
 * Registry of everything this app can do. Used by the dashboard, the nav and
 * every capability page so copy, routes and function IDs live in one place.
 *
 * `kind`:
 *   automatic       – creates a DiscountAutomaticApp backed by a function
 *   code            – creates a DiscountCodeApp backed by a function
 *   cart-transform  – always-on, configured through product metafields
 */
export const CAPABILITIES = [
  {
    key: "tiered-sale",
    title: "Tiered Sale",
    shortTitle: "Tiered Sale",
    route: "/app/create-discount",
    kind: "automatic",
    functionId: "f23d62fa-40f7-49bc-9329-86e1fc269e7e",
    functionHandle: "product-discount",
    summary:
      "Site-wide “spend X, get $Y off” automatic sale. The discount grows in tiers with the cart total and is spread across the eligible items.",
    howItWorks: [
      "Tiers map a minimum cart total (in cents) to a fixed discount (in cents), e.g. 200000 → 22500 means $225 off from $2,000.",
      "Products tagged with an excluded tag still count toward the tier but receive no discount; fully-excluded tags neither count nor get discounted.",
      "The discount is split proportionally over the discountable lines so the order shows the reduction per item.",
      "Only one automatic product discount applies to a cart; deactivate the previous sale before starting a new one.",
    ],
    configSource:
      "Discount metafield product-discount.function-configuration (set by this form).",
    examples: ["Back to School Sale – Up to $225 Off", "Father's Day tiers", "Anniversary sale"],
  },
  {
    key: "dynamic-combo",
    title: "Dynamic Combo Discount",
    shortTitle: "Dynamic Combo",
    route: "/app/createdynamiccombo",
    kind: "automatic",
    functionId: "d5959567-bcf6-433e-9610-4973bd50470b",
    functionHandle: "dynamic-combo",
    summary:
      "Machine + grinder pairs get a per-product amount off, read from each product's combodiscountvalue metafield.",
    howItWorks: [
      "Machines carry the tag combo-builder-machine, grinders combo-builder-grinder; open-box items are ignored.",
      "Each product's custom.combodiscountvalue (whole dollars) is taken off that product when it is paired.",
      "Both products in a pair need a value greater than 0; pairs are matched in cart order.",
      "The discount itself needs no configuration — only a title and dates.",
    ],
    configSource: "Product tags + product metafield custom.combodiscountvalue.",
    examples: ["Boxing Week Combo Discount", "Canada Day Combo Builder"],
  },
  {
    key: "combo-builder",
    title: "Combo Builder (tiered)",
    shortTitle: "Combo Builder",
    route: "/app/create-combo",
    kind: "automatic",
    functionId: "8afdad2b-981b-4f8c-84db-ebf2bda1c537",
    functionHandle: "combo-builder",
    summary:
      "Machine + grinder pairs get a tiered amount off based on their combined price. Powers the storefront combo builder.",
    howItWorks: [
      "Same tags as the dynamic combo (combo-builder-machine / combo-builder-grinder, open-box ignored).",
      "The grinder must cost at least 20% of the machine to qualify.",
      "Tiers map a combined price to a discount; the highest tier met wins and the amount is split across the pair.",
    ],
    configSource:
      "Discount metafield combo-discount.function-configuration (set by this form).",
    examples: ["Storefront combo builder (currently decommissioned)"],
  },
  {
    key: "tiered-coupon",
    title: "Tiered Coupon",
    shortTitle: "Tiered Coupon",
    route: "/app/tiered-coupon",
    kind: "code",
    functionId: "7ee3f064-c7d5-4371-9bb5-66dd55a24ae7",
    functionHandle: "tiered-coupon",
    summary:
      "A discount code where each product decides its own percentage off through the discount_percentage metafield.",
    howItWorks: [
      "Set custom.discount_percentage on products (whole number, e.g. 15 = 15% off).",
      "Products without the metafield are not discounted, even when the code is applied.",
      "Useful for brand-specific or MAP-aware coupons where the percentage differs per product.",
    ],
    configSource: "Product metafield custom.discount_percentage.",
    examples: ["SHHHGM"],
  },
  {
    key: "capped-coupon",
    title: "Capped Coupon",
    shortTitle: "Capped Coupon",
    route: "/app/capped-discount",
    kind: "code",
    functionId: "e1df1996-03c6-4053-9ba6-49efda23424e",
    functionHandle: "capped-discount",
    summary:
      "A percentage-off code limited to selected collections and capped at a maximum dollar amount.",
    howItWorks: [
      "Pick the eligible collections; only products in them are discounted.",
      "If the percentage would exceed the cap, the rate is scaled down so the total discount equals the cap.",
    ],
    configSource:
      "Discount metafield discount_code.function_configuration (set by this form).",
    examples: [],
  },
  {
    key: "bonus-credits",
    title: "Build your own bonus package",
    shortTitle: "Bonus credits",
    route: "/app/bonus-credits",
    kind: "automatic",
    // Filled in after the first deploy of the function (Partners > Extensions);
    // until then the page creates the discount by function handle.
    functionId: null,
    functionHandle: "bonus-credits",
    summary:
      "Machines and grinders in the cart earn credits; the shopper spends them on free gifts in the storefront cart. This function makes the picked gifts free, up to the credit budget.",
    howItWorks: [
      "Credits come from the subtotal of the cart lines whose product type is on the eligible list (gift lines, subscriptions, gift cards and excluded tags do not count). The highest tier reached sets the credits.",
      "The storefront picker adds each gift as a normal cart line with the hidden attribute _bonus_gift. Lines are walked in cart order and each unit is made free while its credit cost still fits.",
      "The attribute alone grants nothing: the function recounts the credits itself, and a product outside the gift list is never free.",
      "countries limits the offer to those markets. previewKey (optional) limits it to carts carrying the _bonus_preview attribute with that value, so it can run in production before launch.",
      "Saving here also writes the storefront copy of the config (shop metafield idc.bonus_credits, without previewKey) so the cart preview and checkout use the same numbers.",
      "Other automatic discounts that do not combine with product discounts will not stack with the free gifts.",
    ],
    configSource:
      "Discount metafield bonus-credits.function-configuration (set by this form); storefront copy in shop metafield idc.bonus_credits.",
    examples: ["Boxing Week Your Way"],
  },
  {
    key: "bundles",
    title: "Bundles & free gifts",
    shortTitle: "Bundles",
    route: "/app/bundles",
    kind: "cart-transform",
    functionId: null,
    functionHandle: "bundler",
    summary:
      "Always on. A product with bundle metafields is expanded in the cart into the product plus its free items at $0 — optionally with one item the customer picks (e.g. a syrup flavour).",
    howItWorks: [
      "Free items: custom.bundle_product_ids (variants) + custom.bundle_product_quantities (index-aligned, default 1) are always added.",
      "Customer choice: custom.bundle_choice_ids lists variants the shopper may pick ONE of; the storefront cart shows a picker and stores the pick in the hidden line attribute _bundle_choice.",
      "US market: carts in the US read ONLY the _us twins (custom.bundle_product_ids_us, custom.bundle_product_quantities_us, custom.bundle_choice_ids_us); every other market reads ONLY the unsuffixed ones. No fallback — a product without _us values has no gift for US shoppers.",
      "The parent keeps its full price; every bundled item is priced at $0 in cart, checkout and the order. Quantities scale with the parent line.",
      "Use the form on this page to apply one configuration to many products at once; it also tags them bundle-parent so they show up in the list below.",
    ],
    configSource:
      "Product metafields custom.bundle_product_ids, custom.bundle_product_quantities, custom.bundle_choice_ids, their _us twins for the US market (+ tag bundle-parent).",
    examples: ["2 × Essential Espresso + free Sweetbird syrup with a machine", "Jura E8 milk accessories"],
  },
];

export const CAPABILITY_BY_KEY = Object.fromEntries(
  CAPABILITIES.map((c) => [c.key, c])
);

export const CAPABILITY_BY_FUNCTION_ID = Object.fromEntries(
  CAPABILITIES.filter((c) => c.functionId).map((c) => [c.functionId, c])
);

export const KIND_LABEL = {
  automatic: "Automatic discount",
  code: "Discount code",
  "cart-transform": "Cart transform",
};
