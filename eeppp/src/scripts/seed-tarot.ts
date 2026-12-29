import {
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows";
import { ExecArgs } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils";

/**
 * Adds the tarot reading products, and lets the store sell in rupiah: it enables
 * IDR, and creates an Indonesia region and a free WhatsApp delivery option there
 * when they are missing. Safe to run on a store that already has
 * data: products whose handle already exists are left untouched.
 *
 * Usage: yarn seed:tarot
 */

type TarotReading = {
  title: string;
  handle: string;
  subtitle: string;
  description: string;
  // Rupiah is the real price. Euro and dollar are rounded conversions, so the
  // products can also be bought in the store's existing regions.
  prices: { idr: number; eur: number; usd: number };
  topics?: string[];
};

const CATEGORY_NAME = "Tarot Readings";

const NOT_COVERED =
  "We do not read on health, gambling or the financial markets.";

const DELIVERY =
  "Sent to you by WhatsApp, free of charge. Please leave your WhatsApp number in the phone field at checkout.";

const readings: TarotReading[] = [
  {
    title: "Life Problem",
    handle: "life-problem",
    subtitle: "One question about what is weighing on you, answered",
    description: `Bring one question about something you are stuck on, and choose whether it is about love, work or something else.

Questions people ask:
“They have been distant lately. What should I do?”
“Is a promotion close, or should I look elsewhere?”

${NOT_COVERED}

3 cards drawn: the problem, its cause and your next step. 4-5 minute reading.`,
    prices: { idr: 75_000, eur: 4, usd: 4 },
    topics: ["Love", "Work", "Other"],
  },
  {
    title: "Life Problem Plus",
    handle: "life-problem-plus",
    subtitle: "One question, with a longer and deeper reading",
    description: `The longer reading. Still one question, but with more cards and about twice the time of Life Problem, so we can look at where the problem started, what keeps it going and what your next step could be.

Choose this one when the short answer will not be enough.

${NOT_COVERED}

5 cards drawn: the problem, its cause, what keeps it going, what can help and your next step. 8-10 minute reading.`,
    prices: { idr: 125_000, eur: 6.5, usd: 7 },
    topics: ["Love", "Work", "Other"],
  },
  {
    title: "Me & Them",
    handle: "me-and-them",
    subtitle: "You, him or her, and what is between you",
    description: `A love and compatibility reading in one. For a partner, a crush, or someone you cannot quite place yet.

In this reading we look at:
- What you bring to the connection
- What he or she brings to it
- What is between you, and where it is heading

7 cards drawn: 2 for you, 2 for them and 3 for what is between you. 8-10 minute reading.`,
    prices: { idr: 225_000, eur: 11.5, usd: 12 },
  },
  {
    title: "Soul Archetype",
    handle: "soul-archetype",
    subtitle: "The character your soul keeps returning to",
    description: `Find out which archetype your soul leans on, and how to grow with it instead of against it.

In this reading we look at:
1. Your soul archetype
2. Its light side
3. Its shadow side
4. What to look after

4 cards drawn, one for each point. 8-10 minute reading.`,
    prices: { idr: 150_000, eur: 7.5, usd: 8 },
  },
  {
    title: "Future Reading",
    handle: "future-reading",
    subtitle: "Your next twelve months, one card at a time",
    description: `One card for each of the next twelve months. We go through what may happen, which doors are opening, and where to slow down.

Good for a birthday, a new year, or the start of something new.

12 cards drawn, one for each month. 8-10 minute reading.`,
    prices: { idr: 325_000, eur: 16.5, usd: 17.5 },
  },
  {
    title: "Past Life Reading",
    handle: "past-life-reading",
    subtitle: "What you carried here from the life before",
    description: `What you went through in a past life can still echo in this one. This reading follows that echo back, then brings it home.

In this reading we look at:
- The mood of your past life
- The obstacle or wound you carried out of it
- Your purpose in this life
- An affirmation to keep with you

4 cards drawn, one for each point. 10-12 minute reading.`,
    prices: { idr: 250_000, eur: 12.5, usd: 13.5 },
  },
];

export default async function seedTarotReadings({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const storeModuleService = container.resolve(Modules.STORE);

  const backendUrl = (
    process.env.MEDUSA_BACKEND_URL || "http://localhost:9000"
  ).replace(/\/$/, "");
  const imageUrl = (handle: string, name: "cover" | "spread") =>
    `${backendUrl}/static/tarot/${handle}-${name}.webp`;

  // The relation has to be asked for: without it the currencies look empty, and
  // the update below would replace them instead of adding to them.
  const [store] = await storeModuleService.listStores(
    {},
    { relations: ["supported_currencies"] }
  );
  const salesChannelId = store?.default_sales_channel_id;
  if (!salesChannelId) {
    throw new Error(
      "The store has no default sales channel. Run `yarn seed` first, or set one in the admin."
    );
  }

  const currencies = store.supported_currencies ?? [];
  if (!currencies.some((c) => c.currency_code === "idr")) {
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: store.id },
        update: {
          supported_currencies: [
            ...currencies.map(({ currency_code, is_default }) => ({
              currency_code,
              is_default,
            })),
            { currency_code: "idr", is_default: !currencies.length },
          ],
        },
      },
    });
    logger.info("Enabled IDR on the store.");
  }

  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "countries.iso_2"],
  });
  if (!regions.some((r) => r.countries?.some((c) => c?.iso_2 === "id"))) {
    await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: "Indonesia",
            currency_code: "idr",
            countries: ["id"],
            payment_providers: ["pp_system_default"],
          },
        ],
      },
    });
    logger.info("Created the Indonesia region.");
  }

  const { data: shippingOptions } = await query.graph({
    entity: "shipping_option",
    fields: ["id", "service_zone.geo_zones.country_code"],
  });
  const deliversToIndonesia = shippingOptions.some((option) =>
    option.service_zone?.geo_zones?.some((zone) => zone?.country_code === "id")
  );
  if (!deliversToIndonesia) {
    await addWhatsAppDelivery(container, salesChannelId);
    logger.info("Added free WhatsApp delivery for Indonesia.");
  }

  const { data: existing } = await query.graph({
    entity: "product",
    fields: ["handle"],
    filters: { handle: readings.map((r) => r.handle) },
  });
  const existingHandles = new Set(existing.map((p) => p.handle));
  const missing = readings.filter((r) => !existingHandles.has(r.handle));

  if (!missing.length) {
    logger.info("All tarot readings already exist, nothing to do.");
    return;
  }

  const { data: categories } = await query.graph({
    entity: "product_category",
    fields: ["id"],
    filters: { name: CATEGORY_NAME },
  });
  let categoryId = categories[0]?.id;

  if (!categoryId) {
    const { result } = await createProductCategoriesWorkflow(container).run({
      input: {
        product_categories: [{ name: CATEGORY_NAME, is_active: true }],
      },
    });
    categoryId = result[0].id;
  }

  await createProductsWorkflow(container).run({
    input: {
      products: missing.map((reading) => {
        const optionTitle = reading.topics ? "Topic" : "Reading";
        const optionValues = reading.topics ?? ["Standard"];

        return {
          title: reading.title,
          subtitle: reading.subtitle,
          description: `${reading.description}\n\n${DELIVERY}`,
          handle: reading.handle,
          status: ProductStatus.PUBLISHED,
          category_ids: [categoryId],
          thumbnail: imageUrl(reading.handle, "cover"),
          images: [
            { url: imageUrl(reading.handle, "cover") },
            { url: imageUrl(reading.handle, "spread") },
          ],
          options: [{ title: optionTitle, values: optionValues }],
          variants: optionValues.map((value) => ({
            title: value,
            sku: `TAROT-${reading.handle}-${value}`.toUpperCase(),
            // A reading is a service, so there is no stock to run out of.
            manage_inventory: false,
            options: { [optionTitle]: value },
            prices: [
              { currency_code: "idr", amount: reading.prices.idr },
              { currency_code: "eur", amount: reading.prices.eur },
              { currency_code: "usd", amount: reading.prices.usd },
            ],
          })),
          sales_channels: [{ id: salesChannelId }],
        };
      }),
    },
  });

  logger.info(`Added ${missing.length} tarot readings.`);
}

// Checkout always asks for a delivery method, so readings need one even though
// nothing is shipped. Indonesia only: elsewhere it would also be offered for
// physical products.
async function addWhatsAppDelivery(
  container: ExecArgs["container"],
  salesChannelId: string
) {
  const remoteLink = container.resolve(ContainerRegistrationKeys.REMOTE_LINK);
  const fulfillmentModuleService = container.resolve(Modules.FULFILLMENT);

  let [shippingProfile] = await fulfillmentModuleService.listShippingProfiles({
    type: "default",
  });
  if (!shippingProfile) {
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: "Default", type: "default" }] },
    });
    shippingProfile = result[0];
  }

  const {
    result: [location],
  } = await createStockLocationsWorkflow(container).run({
    input: {
      locations: [
        {
          name: "Online readings",
          address: { country_code: "ID", address_1: "" },
        },
      ],
    },
  });

  const fulfillmentSet = await fulfillmentModuleService.createFulfillmentSets({
    name: "WhatsApp delivery",
    type: "shipping",
    service_zones: [
      {
        name: "Indonesia",
        geo_zones: [{ country_code: "id", type: "country" }],
      },
    ],
  });

  await remoteLink.create([
    {
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    },
    {
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    },
  ]);

  await linkSalesChannelsToStockLocationWorkflow(container).run({
    input: { id: location.id, add: [salesChannelId] },
  });

  await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: "WhatsApp",
        price_type: "flat",
        provider_id: "manual_manual",
        service_zone_id: fulfillmentSet.service_zones[0].id,
        shipping_profile_id: shippingProfile.id,
        type: {
          label: "WhatsApp",
          description: "Your reading is sent to your WhatsApp number.",
          code: "whatsapp",
        },
        prices: [{ currency_code: "idr", amount: 0 }],
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      },
    ],
  });
}
