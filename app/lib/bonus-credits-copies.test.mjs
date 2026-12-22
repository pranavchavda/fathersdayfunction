// node --test app/lib/bonus-credits-copies.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

import {
  FUNCTION_CONFIG_MAX_BYTES,
  displayCopy,
  functionConfigValue,
  functionCopy,
  withDisplay,
} from "./bonus-credits-copies.js";

const V = (n) => `gid://shopify/ProductVariant/${n}`;
const config = (count) => ({
  handle: "boxing-week-your-way",
  countries: ["CA"],
  eligibleProductTypes: ["Espresso Machines", "Grinders", "Combos"],
  excludedTags: ["openbox", "open-box"],
  tiers: [{ min: 500, credits: 1 }, { min: 4500, credits: 18 }],
  gifts: Array.from({ length: count }, (_, i) => ({
    variantId: V(44697341853730 + i),
    credits: 1 + (i % 16),
    category: "Hot chocolate and syrups",
    label: `Sweetbird Hazelnut Sugar-Free Syrup 1 L ${i}`,
  })),
  categories: ["Hot chocolate and syrups"],
  previewKey: "s3cret-preview-key-value",
  parkedPreviewKey: null,
});

test("the function copy keeps the rules and the key, and drops the names", () => {
  const full = config(2);
  const slim = functionCopy(full);
  assert.deepEqual(slim.gifts, [{ variantId: V(44697341853730), credits: 1 }, { variantId: V(44697341853731), credits: 2 }]);
  assert.equal("categories" in slim, false);
  assert.equal(slim.previewKey, full.previewKey);
  assert.deepEqual(slim.tiers, full.tiers);
  assert.deepEqual(slim.excludedTags, full.excludedTags);
});

test("function copy + display copy round-trips to the full config", () => {
  const full = config(5);
  assert.deepEqual(withDisplay(functionCopy(full), displayCopy(full)), full);
});

test("names can come from the storefront copy, and a missing source changes nothing", () => {
  const full = config(3);
  const { previewKey: _key, parkedPreviewKey: _parked, ...storefront } = full;
  assert.deepEqual(withDisplay(functionCopy(full), { ...storefront, previewOnly: true }), full);
  assert.deepEqual(withDisplay(functionCopy(full), null), functionCopy(full));
  assert.deepEqual(withDisplay(functionCopy(full), { off: true }), functionCopy(full));
});

test("a list the size of the real one fits, where the full config would not", () => {
  const full = config(69);
  assert.ok(new TextEncoder().encode(JSON.stringify(full)).length > 10000);
  const { bytes, error } = functionConfigValue(full);
  assert.equal(error, null);
  assert.ok(bytes < FUNCTION_CONFIG_MAX_BYTES);
});

test("a list too long for the function is refused", () => {
  const { error } = functionConfigValue(config(200));
  assert.match(error, /too long for the checkout function/);
});
