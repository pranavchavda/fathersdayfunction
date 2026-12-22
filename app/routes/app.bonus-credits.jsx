import { useEffect, useState } from "react";
import { json } from "@remix-run/node";
import { useFetcher, useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  Checkbox,
  FormLayout,
  InlineStack,
  Link,
  List,
  Text,
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { CapabilityPage } from "../components/CapabilityPage";
import { CAPABILITY_BY_KEY } from "../lib/capabilities";
import { adminDiscountsListUrl } from "../lib/admin-urls";
import {
  CONFIG_KEY,
  CONFIG_NAMESPACE,
  parseConfig,
} from "../../extensions/bonus-credits/src/bonus-credits-core";
import {
  DISPLAY_KEY,
  displayCopy,
  functionConfigValue,
  withDisplay,
} from "../lib/bonus-credits-copies";

const CAPABILITY = CAPABILITY_BY_KEY["bonus-credits"];
const STOREFRONT_NAMESPACE = "idc";
const STOREFRONT_KEY = "bonus_credits";

const DEFAULT_CONFIG = {
  handle: "boxing-week-your-way",
  countries: ["CA"],
  eligibleProductTypes: ["Espresso Machines", "Grinders", "Combos"],
  excludedTags: [],
  tiers: [
    { min: 500, credits: 1 },
    { min: 1000, credits: 3 },
    { min: 1500, credits: 5 },
    { min: 2000, credits: 8 },
    { min: 3000, credits: 14 },
    { min: 4500, credits: 18 },
  ],
  gifts: [],
  previewKey: "",
};

const DISCOUNTS_QUERY = `#graphql
  query BonusCreditDiscounts {
    shop {
      id
      metafield(namespace: "${STOREFRONT_NAMESPACE}", key: "${STOREFRONT_KEY}") { value }
    }
    discountNodes(first: 100, query: "type:app", sortKey: CREATED_AT, reverse: true) {
      nodes {
        id
        metafield(namespace: "${CONFIG_NAMESPACE}", key: "${CONFIG_KEY}") { value }
        display: metafield(namespace: "${CONFIG_NAMESPACE}", key: "${DISPLAY_KEY}") { value }
        discount {
          __typename
          ... on DiscountAutomaticApp { title status startsAt endsAt }
        }
      }
    }
  }
`;

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const body = await (await admin.graphql(DISCOUNTS_QUERY)).json();
  const storefrontCopy = parseJson(body?.data?.shop?.metafield?.value);
  const discounts = (body?.data?.discountNodes?.nodes || [])
    .filter((n) => n.metafield?.value && n.discount?.__typename === "DiscountAutomaticApp")
    .map((n) => ({
      id: n.id,
      title: n.discount.title,
      status: n.discount.status,
      startsAt: n.discount.startsAt,
      endsAt: n.discount.endsAt,
      // The function's copy holds no gift names (see bonus-credits-copies.js):
      // put them back so the editor shows, and saves, the whole config. An
      // offer saved before the display metafield existed takes them from the
      // storefront copy, when that copy belongs to the same offer.
      config: editorConfig(n.metafield.value, n.display?.value, storefrontCopy),
    }));
  return json({ shop: session.shop, discounts });
};

function parseJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function editorConfig(functionValue, displayValue, storefrontCopy) {
  const stored = parseJson(functionValue);
  if (!stored) return functionValue;
  let display = parseJson(displayValue);
  if (!display && storefrontCopy && storefrontCopy.handle === stored.handle) display = storefrontCopy;
  return JSON.stringify(withDisplay(stored, display));
}

/** The two discount metafields for a config: what the function reads, and the gift names beside it. */
function discountMetafields(config, value, ownerId) {
  const owner = ownerId ? { ownerId } : {};
  return [
    { ...owner, namespace: CONFIG_NAMESPACE, key: CONFIG_KEY, type: "json", value },
    { ...owner, namespace: CONFIG_NAMESPACE, key: DISPLAY_KEY, type: "json", value: JSON.stringify(displayCopy(config)) },
  ];
}

/** The config as edited: validated, and always carrying `excludedTags` (it feeds the function's input variable). */
function normalise(raw) {
  const config = parseConfig(raw);
  if (!config) return null;
  // The EspressoBot CMS parks the preview key here when the offer goes live,
  // so "back to preview" can restore it. Keep it across saves from this page.
  let parked = null;
  try {
    parked = (typeof raw === "string" ? JSON.parse(raw) : raw)?.parkedPreviewKey;
  } catch {
    parked = null;
  }
  return typeof parked === "string" && parked
    ? { ...config, parkedPreviewKey: parked }
    : config;
}

async function gql(admin, query, variables) {
  const body = await (await admin.graphql(query, { variables })).json();
  return body;
}

async function writeStorefrontCopy(admin, config) {
  // previewKey stays server-side: the storefront metafield is public.
  const { previewKey: _omit, parkedPreviewKey: _parked, ...publicConfig } = config || {};
  const shop = await gql(admin, `#graphql
    query { shop { id } }`);
  const body = await gql(
    admin,
    `#graphql
      mutation SetStorefrontCopy($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`,
    {
      metafields: [
        {
          ownerId: shop?.data?.shop?.id,
          namespace: STOREFRONT_NAMESPACE,
          key: STOREFRONT_KEY,
          type: "json",
          // `off` tells the storefront to remove picks that are no longer free.
          // previewOnly (a boolean, never the key) keeps storefronts without
          // the preview key from showing the offer before launch.
          value: JSON.stringify(
            config
              ? { ...publicConfig, previewOnly: Boolean(config.previewKey) }
              : { off: true }
          ),
        },
      ],
    }
  );
  return [
    ...(body?.errors || []).map((e) => e.message),
    ...(body?.data?.metafieldsSet?.userErrors || []).map((e) => e.message),
  ];
}

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  const errors = [];
  let discountId = form.get("discountId") || null;
  let done = "";

  try {
    if (intent === "storefront-off") {
      errors.push(...(await writeStorefrontCopy(admin, null)));
      return json({ done: errors.length ? "" : "Storefront picker turned off.", errors, warnings: [] });
    }

    if (intent === "details" && discountId) {
      const startsAt = String(form.get("startsAt") || "");
      const endsAt = String(form.get("endsAt") || "");
      const title = String(form.get("title") || "").trim();
      if (!title || !startsAt) {
        return json({ done: "", errors: ["A title and a start time are required."], warnings: [] });
      }
      const body = await gql(
        admin,
        `#graphql
          mutation UpdateBonusCreditsDiscount($id: ID!, $discount: DiscountAutomaticAppInput!) {
            discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $discount) {
              automaticAppDiscount { discountId status }
              userErrors { field message }
            }
          }`,
        { id: discountId, discount: { title, startsAt, endsAt: endsAt || null } }
      );
      errors.push(...(body?.errors || []).map((e) => e.message));
      errors.push(...(body?.data?.discountAutomaticAppUpdate?.userErrors || []).map((e) => e.message));
      return json({ done: errors.length ? "" : "Discount details saved.", errors, warnings: [] });
    }

    if ((intent === "activate" || intent === "deactivate") && discountId) {
      const field = intent === "activate" ? "discountAutomaticActivate" : "discountAutomaticDeactivate";
      const body = await gql(
        admin,
        `#graphql
          mutation ToggleBonusCreditsDiscount($id: ID!) {
            ${field}(id: $id) {
              automaticDiscountNode { id }
              userErrors { field message }
            }
          }`,
        { id: discountId }
      );
      errors.push(...(body?.errors || []).map((e) => e.message));
      errors.push(...(body?.data?.[field]?.userErrors || []).map((e) => e.message));
      return json({
        done: errors.length ? "" : intent === "activate" ? "Discount activated." : "Discount deactivated.",
        errors,
        warnings: [],
      });
    }

    const config = normalise(form.get("config"));
    if (!config) {
      return json({
        done: "",
        errors: ["The config is not valid JSON with at least one tier, one gift and one eligible product type."],
        warnings: [],
      });
    }
    // Fail closed: without a preview key the offer is live for every cart in
    // its markets, so that has to be asked for explicitly.
    if (!config.previewKey && form.get("live") !== "yes") {
      return json({
        done: "",
        errors: [
          "No previewKey in the config. Add one to keep the offer preview-only, or tick “Open to every customer” to go live.",
        ],
        warnings: [],
      });
    }
    if (config.previewKey && (config.previewKey.length < 12 || /replace|changeme|secret/i.test(config.previewKey))) {
      return json({ done: "", errors: ["previewKey must be a random string of at least 12 characters."], warnings: [] });
    }
    // The function gets the rules and {variantId, credits} only: Shopify does
    // not hand it a metafield over 10,000 bytes.
    const { value, error: sizeError } = functionConfigValue(config);
    if (sizeError) {
      return json({ done: "", errors: [sizeError], warnings: [] });
    }

    if (intent === "create") {
      const body = await gql(
        admin,
        `#graphql
          mutation CreateBonusCredits($discount: DiscountAutomaticAppInput!) {
            discountAutomaticAppCreate(automaticAppDiscount: $discount) {
              automaticAppDiscount { discountId status }
              userErrors { field message }
            }
          }`,
        {
          discount: {
            title: String(form.get("title") || "Bonus package"),
            ...(CAPABILITY.functionId
              ? { functionId: CAPABILITY.functionId }
              : { functionHandle: CAPABILITY.functionHandle }),
            startsAt: new Date(String(form.get("startsAt"))).toISOString(),
            endsAt: form.get("endsAt") ? new Date(String(form.get("endsAt"))).toISOString() : null,
            discountClasses: ["PRODUCT"],
            // Gifts must stay free next to sale prices, add-on discounts and codes.
            combinesWith: { productDiscounts: true, orderDiscounts: true, shippingDiscounts: true },
            metafields: discountMetafields(config, value),
          },
        }
      );
      const payload = body?.data?.discountAutomaticAppCreate;
      errors.push(...(body?.errors || []).map((e) => e.message));
      errors.push(...(payload?.userErrors || []).map((e) => e.message));
      discountId = payload?.automaticAppDiscount?.discountId || null;
      if (discountId) done = "Discount created.";
    } else if (intent === "save" && discountId) {
      const body = await gql(
        admin,
        `#graphql
          mutation SaveBonusCredits($metafields: [MetafieldsSetInput!]!) {
            metafieldsSet(metafields: $metafields) { userErrors { field message } }
          }`,
        { metafields: discountMetafields(config, value, discountId) }
      );
      errors.push(...(body?.errors || []).map((e) => e.message));
      errors.push(...(body?.data?.metafieldsSet?.userErrors || []).map((e) => e.message));
      if (errors.length === 0) done = "Config saved.";
    } else {
      errors.push("Nothing to do.");
    }

    const warnings = errors.length
      ? []
      : (await writeStorefrontCopy(admin, config)).map((m) => `Storefront copy not written: ${m}`);
    return json({ done, errors, warnings, discountId });
  } catch (error) {
    return json({ done: "", errors: [error?.message || "Request failed"], warnings: [] });
  }
};

function toDateTimeLocal(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** datetime-local value (browser timezone) -> ISO string; "" when empty or invalid. */
function localToIso(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function pretty(raw) {
  try {
    return JSON.stringify(typeof raw === "string" ? JSON.parse(raw) : raw, null, 2);
  } catch {
    return String(raw || "");
  }
}

function ConfigSummary({ text }) {
  const config = parseConfig(text);
  if (!config) {
    return (
      <Text as="p" tone="critical">
        Not valid yet: needs JSON with tiers, gifts and eligibleProductTypes.
      </Text>
    );
  }
  return (
    <BlockStack gap="200">
      <Text as="p" variant="bodySm">
        Earns on: {config.eligibleProductTypes.join(", ")} · Markets:{" "}
        {config.countries.join(", ") || "all"} · {config.gifts.length} gifts
      </Text>
      <InlineStack gap="200">
        {config.tiers.map((t) => (
          <Badge key={t.min}>{`$${t.min.toLocaleString("en-CA")}+ → ${t.credits}`}</Badge>
        ))}
      </InlineStack>
      {config.previewKey ? (
        <Badge tone="attention">Preview only: needs the _bonus_preview cart attribute</Badge>
      ) : (
        <Badge tone="success">Open to every cart in its markets</Badge>
      )}
    </BlockStack>
  );
}

export default function BonusCreditsPage() {
  const { shop, discounts } = useLoaderData();
  const fetcher = useFetcher();
  const current = discounts[0] || null;

  const [title, setTitle] = useState("Boxing Week Your Way");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [config, setConfig] = useState(pretty(current ? current.config : DEFAULT_CONFIG));
  const [live, setLive] = useState(false);
  const [editTitle, setEditTitle] = useState(current?.title || "");
  const [editStarts, setEditStarts] = useState("");
  const [editEnds, setEditEnds] = useState("");

  useEffect(() => {
    setStartsAt(toDateTimeLocal(new Date()));
  }, []);

  // Show the discount's own dates in the merchant's timezone (client only,
  // so server and client markup match).
  useEffect(() => {
    setEditTitle(current?.title || "");
    setEditStarts(current?.startsAt ? toDateTimeLocal(new Date(current.startsAt)) : "");
    setEditEnds(current?.endsAt ? toDateTimeLocal(new Date(current.endsAt)) : "");
  }, [current?.title, current?.startsAt, current?.endsAt]);

  const valid = Boolean(parseConfig(config));
  const busy = fetcher.state !== "idle";
  const submit = (intent) => {
    const data = new FormData();
    data.set("intent", intent);
    data.set("config", config);
    const details = intent === "details";
    data.set("title", (details ? editTitle : title).trim());
    data.set("startsAt", localToIso(details ? editStarts : startsAt));
    data.set("endsAt", localToIso(details ? editEnds : endsAt));
    data.set("live", live ? "yes" : "no");
    if (current) data.set("discountId", current.id);
    fetcher.submit(data, { method: "POST" });
  };
  const result = fetcher.data;

  return (
    <CapabilityPage
      capabilityKey="bonus-credits"
      aside={
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              What this config does
            </Text>
            <ConfigSummary text={config} />
          </BlockStack>
        </Card>
      }
    >
      <BlockStack gap="400">
        {result?.done ? <Banner tone="success" title={result.done} /> : null}
        {result?.errors?.length ? (
          <Banner tone="critical" title="Not saved">
            <List type="bullet">
              {result.errors.map((m, i) => (
                <List.Item key={i}>{m}</List.Item>
              ))}
            </List>
          </Banner>
        ) : null}
        {result?.warnings?.length ? (
          <Banner tone="warning" title="Saved, with a problem">
            <List type="bullet">
              {result.warnings.map((m, i) => (
                <List.Item key={i}>{m}</List.Item>
              ))}
            </List>
          </Banner>
        ) : null}

        {current ? (
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingMd">
                  The discount
                </Text>
                <Badge tone={current.status === "ACTIVE" ? "success" : "attention"}>
                  {current.status.charAt(0) + current.status.slice(1).toLowerCase()}
                </Badge>
              </InlineStack>
              <FormLayout>
                <TextField
                  label="Title"
                  value={editTitle}
                  onChange={setEditTitle}
                  helpText="Shown to customers next to the free gifts."
                  autoComplete="off"
                />
                <FormLayout.Group>
                  <TextField
                    label="Starts"
                    type="datetime-local"
                    value={editStarts}
                    onChange={setEditStarts}
                    autoComplete="off"
                  />
                  <TextField
                    label="Ends (leave empty for no end)"
                    type="datetime-local"
                    value={editEnds}
                    onChange={setEditEnds}
                    autoComplete="off"
                    error={
                      editStarts && editEnds && editEnds <= editStarts
                        ? "Must be after the start"
                        : undefined
                    }
                  />
                </FormLayout.Group>
              </FormLayout>
              <Text as="p" variant="bodySm" tone="subdued">
                Times are in your timezone. Deactivating stops the free gifts at checkout; also
                turn the storefront picker off below so carts are cleaned up.
              </Text>
              <InlineStack align="space-between" blockAlign="center">
                <Link url={adminDiscountsListUrl(shop)} target="_top">
                  All discounts in Shopify admin
                </Link>
                <InlineStack gap="200">
                  <Button
                    onClick={() => submit(current.status === "ACTIVE" || current.status === "SCHEDULED" ? "deactivate" : "activate")}
                    disabled={busy}
                    tone={current.status === "ACTIVE" || current.status === "SCHEDULED" ? "critical" : undefined}
                  >
                    {current.status === "ACTIVE" || current.status === "SCHEDULED" ? "Deactivate" : "Activate"}
                  </Button>
                  <Button
                    onClick={() => submit("details")}
                    loading={busy}
                    disabled={!editTitle.trim() || !editStarts || (editEnds && editEnds <= editStarts)}
                  >
                    Save title and dates
                  </Button>
                </InlineStack>
              </InlineStack>
            </BlockStack>
          </Card>
        ) : null}

        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              {current ? "Edit the config" : "New bonus package discount"}
            </Text>
            <FormLayout>
              {current ? null : (
                <>
                  <TextField
                    label="Title"
                    value={title}
                    onChange={setTitle}
                    helpText="Shown to customers next to the free gifts."
                    autoComplete="off"
                  />
                  <FormLayout.Group>
                    <TextField
                      label="Starts"
                      type="datetime-local"
                      value={startsAt}
                      onChange={setStartsAt}
                      autoComplete="off"
                    />
                    <TextField
                      label="Ends (optional)"
                      type="datetime-local"
                      value={endsAt}
                      onChange={setEndsAt}
                      autoComplete="off"
                    />
                  </FormLayout.Group>
                </>
              )}
              <TextField
                label="Config (JSON)"
                value={config}
                onChange={setConfig}
                multiline={18}
                monospaced
                autoComplete="off"
                error={valid ? undefined : "Needs valid JSON with tiers, gifts and eligibleProductTypes"}
                helpText="gifts: [{ variantId: gid://shopify/ProductVariant/…, credits: N }]. previewKey keeps the offer to preview carts; remove it and tick the box below to go live."
              />
              <Checkbox
                label="Open to every customer (allow saving without a previewKey)"
                checked={live}
                onChange={setLive}
              />
            </FormLayout>
            <InlineStack align="end" gap="200">
              <Button onClick={() => submit("storefront-off")} disabled={busy} tone="critical">
                Turn the storefront picker off (removes unpaid picks from carts)
              </Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={!valid || (!current && (!title.trim() || !startsAt))}
                onClick={() => submit(current ? "save" : "create")}
              >
                {current ? "Save config" : "Create discount"}
              </Button>
            </InlineStack>
          </BlockStack>
        </Card>
      </BlockStack>
    </CapabilityPage>
  );
}
