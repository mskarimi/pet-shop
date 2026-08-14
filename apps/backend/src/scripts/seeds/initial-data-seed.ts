import type { MedusaContainer } from "@medusajs/framework";
import type {
  IApiKeyModuleService,
  ICartModuleService,
  ICustomerModuleService,
  IFulfillmentModuleService,
  IInventoryService,
  IOrderModuleService,
  IPaymentModuleService,
  IProductModuleService,
  IRegionModuleService,
  ISalesChannelModuleService,
  IStockLocationService,
  IStoreModuleService,
  ITaxModuleService,
  RemoteQueryFunction,
  ServiceZoneDTO,
} from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  LINKS,
  Modules,
} from "@medusajs/framework/utils";
import {
  createApiKeysWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createStoresWorkflow,
  createTaxRatesWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
  updateServiceZonesWorkflow,
  updateShippingOptionsWorkflow,
  updateShippingProfilesWorkflow,
  updateStoresWorkflow,
  updateTaxRatesWorkflow,
} from "@medusajs/medusa/core-flows";

import { seedIranLocations } from "../../modules/location/seed";
import { seedDogAndCatProductCategories } from "./product-category-seed";

const IRAN_COUNTRY_CODE = "ir";
const IRR_CURRENCY_CODE = "irr";
const IRAN_REGION_NAME = "ایران";
const DEFAULT_SALES_CHANNEL_NAME = "فروشگاه آنلاین";
const STOREFRONT_API_KEY_TITLE = "Storefront";
const MAIN_LOCATION_NAME = "انبار مرکزی";
const DEFAULT_SHIPPING_PROFILE_NAME = "پروفایل ارسال پیش‌فرض";
const FULFILLMENT_SET_NAME = "ارسال سفارش‌ها";
const IRAN_SERVICE_ZONE_NAME = "سراسر ایران";
const FREE_SHIPPING_OPTION_NAME = "ارسال رایگان";
const FREE_SHIPPING_TYPE_CODE = "free-shipping";
const IRAN_VAT_CODE = "IR-VAT";
const IRAN_VAT_RATE = 10;

type SeedCounts = {
  created: number;
  reused: number;
  updated: number;
};

type UnchangedCommerceCounts = {
  products: number;
  productCategories: number;
  inventoryItems: number;
  inventoryLevels: number;
  reservations: number;
  customers: number;
  carts: number;
  orders: number;
};

type ApiKeySalesChannelLink = {
  api_key_id: string;
  sales_channel_id: string;
};

type SalesChannelLocationLink = {
  sales_channel_id: string;
  location_id: string;
};

type LocationFulfillmentProviderLink = {
  stock_location_id: string;
  fulfillment_provider_id: string;
};

type LocationFulfillmentSetLink = {
  stock_location_id: string;
  fulfillment_set_id: string;
};

type RegionPaymentProviderLink = {
  region_id: string;
  payment_provider_id: string;
};

type ShippingOptionPriceGraph = {
  id: string;
  amount: number;
  currency_code: string;
  price_rules: Array<{ attribute: string; value: string }>;
};

const hasShippingOptionPrices = (
  value: unknown,
): value is { prices: ShippingOptionPriceGraph[] } =>
  typeof value === "object" &&
  value !== null &&
  "prices" in value &&
  Array.isArray(value.prices);

const increment = (counts: SeedCounts, key: keyof SeedCounts): void => {
  counts[key] += 1;
};

const sameStrings = (left: string[], right: string[]): boolean =>
  left.length === right.length &&
  [...left].sort().every((value, index) => value === [...right].sort()[index]);

function assertInvariant(
  condition: boolean,
  message: string,
): asserts condition {
  if (!condition) {
    throw new Error(`[initial-data-seed] Final validation failed: ${message}`);
  }
}

const listLinks = async <TLink extends object>(
  remoteQuery: RemoteQueryFunction,
  service: string,
  filters: Record<string, string | string[]>,
  fields: string[],
): Promise<TLink[]> => {
  const links: TLink[] = await remoteQuery({
    service,
    args: [{ name: "filters", value: filters }],
    fields,
  });

  return links;
};

const getUnchangedCommerceCounts = async (
  productService: IProductModuleService,
  inventoryService: IInventoryService,
  customerService: ICustomerModuleService,
  cartService: ICartModuleService,
  orderService: IOrderModuleService,
): Promise<UnchangedCommerceCounts> => {
  const [
    [, products],
    [, productCategories],
    [, inventoryItems],
    [, inventoryLevels],
    [, reservations],
    [, customers],
    [, carts],
    [, orders],
  ] = await Promise.all([
    productService.listAndCountProducts({}, { take: 1 }),
    productService.listAndCountProductCategories({}, { take: 1 }),
    inventoryService.listAndCountInventoryItems({}, { take: 1 }),
    inventoryService.listAndCountInventoryLevels({}, { take: 1 }),
    inventoryService.listAndCountReservationItems({}, { take: 1 }),
    customerService.listAndCountCustomers({}, { take: 1 }),
    cartService.listAndCountCarts({}, { take: 1 }),
    orderService.listAndCountOrders({}, { take: 1 }),
  ]);

  return {
    products,
    productCategories,
    inventoryItems,
    inventoryLevels,
    reservations,
    customers,
    carts,
    orders,
  };
};

export default async function initialDataSeed({
  container,
}: {
  container: MedusaContainer;
}): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const link = container.resolve(ContainerRegistrationKeys.LINK);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const remoteQuery = container.resolve(ContainerRegistrationKeys.REMOTE_QUERY);
  const storeService = container.resolve<IStoreModuleService>(Modules.STORE);
  const salesChannelService = container.resolve<ISalesChannelModuleService>(
    Modules.SALES_CHANNEL,
  );
  const apiKeyService = container.resolve<IApiKeyModuleService>(
    Modules.API_KEY,
  );
  const regionService = container.resolve<IRegionModuleService>(Modules.REGION);
  const paymentService = container.resolve<IPaymentModuleService>(
    Modules.PAYMENT,
  );
  const taxService = container.resolve<ITaxModuleService>(Modules.TAX);
  const fulfillmentService = container.resolve<IFulfillmentModuleService>(
    Modules.FULFILLMENT,
  );
  const stockLocationService = container.resolve<IStockLocationService>(
    Modules.STOCK_LOCATION,
  );
  const productService = container.resolve<IProductModuleService>(
    Modules.PRODUCT,
  );
  const inventoryService = container.resolve<IInventoryService>(
    Modules.INVENTORY,
  );
  const customerService = container.resolve<ICustomerModuleService>(
    Modules.CUSTOMER,
  );
  const cartService = container.resolve<ICartModuleService>(Modules.CART);
  const orderService = container.resolve<IOrderModuleService>(Modules.ORDER);
  const counts: SeedCounts = { created: 0, reused: 0, updated: 0 };
  const commerceCountsBefore = await getUnchangedCommerceCounts(
    productService,
    inventoryService,
    customerService,
    cartService,
    orderService,
  );

  const stores = await storeService.listStores(
    {},
    {
      relations: ["supported_currencies"],
      take: 2,
    },
  );
  assertInvariant(
    stores.length <= 1,
    `expected at most one store, found ${stores.length}`,
  );
  let store = stores[0];
  if (!store) {
    const { result } = await createStoresWorkflow(container).run({
      input: {
        stores: [
          {
            name: "فروشگاه سرزمین پنجه ها",
            supported_currencies: [
              { currency_code: IRR_CURRENCY_CODE, is_default: true },
            ],
          },
        ],
      },
    });
    store = result[0];
    increment(counts, "created");
  } else {
    const storeCurrencies = store.supported_currencies ?? [];
    const storeNeedsInitialUpdate =
      store.name !== "فروشگاه سرزمین پنجه ها" ||
      storeCurrencies.length !== 1 ||
      storeCurrencies[0]?.currency_code !== IRR_CURRENCY_CODE ||
      !storeCurrencies[0]?.is_default;

    if (storeNeedsInitialUpdate) {
      const { result } = await updateStoresWorkflow(container).run({
        input: {
          selector: { id: store.id },
          update: {
            name: "فروشگاه سرزمین پنجه ها",
            supported_currencies: [
              { currency_code: IRR_CURRENCY_CODE, is_default: true },
            ],
          },
        },
      });
      store = result[0];
      increment(counts, "updated");
    } else {
      increment(counts, "reused");
    }
  }
  assertInvariant(Boolean(store), "store could not be created or resolved");
  logger.info("[initial-data-seed] Store configured");
  logger.info("[initial-data-seed] IRR currency configured");

  const matchingSalesChannels = await salesChannelService.listSalesChannels(
    { name: DEFAULT_SALES_CHANNEL_NAME },
    { take: 2 },
  );
  assertInvariant(
    matchingSalesChannels.length <= 1,
    `found duplicate sales channels named ${DEFAULT_SALES_CHANNEL_NAME}`,
  );
  let defaultSalesChannel = matchingSalesChannels[0];
  if (!defaultSalesChannel) {
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: {
        salesChannelsData: [
          {
            name: DEFAULT_SALES_CHANNEL_NAME,
            description: "کانال فروش پیش‌فرض فروشگاه آنلاین",
            is_disabled: false,
          },
        ],
      },
    });
    defaultSalesChannel = result[0];
    increment(counts, "created");
  } else if (
    defaultSalesChannel.description !== "کانال فروش پیش‌فرض فروشگاه آنلاین" ||
    defaultSalesChannel.is_disabled
  ) {
    defaultSalesChannel = await salesChannelService.updateSalesChannels(
      defaultSalesChannel.id,
      {
        description: "کانال فروش پیش‌فرض فروشگاه آنلاین",
        is_disabled: false,
      },
    );
    increment(counts, "updated");
  } else {
    increment(counts, "reused");
  }
  assertInvariant(
    Boolean(defaultSalesChannel),
    "default sales channel could not be resolved",
  );
  logger.info("[initial-data-seed] Default sales channel created/reused");

  const storefrontApiKeys = await apiKeyService.listApiKeys(
    { title: STOREFRONT_API_KEY_TITLE, type: "publishable" },
    { take: 2 },
  );
  assertInvariant(
    storefrontApiKeys.length <= 1,
    `found duplicate publishable API keys titled ${STOREFRONT_API_KEY_TITLE}`,
  );
  let storefrontApiKey = storefrontApiKeys[0];
  if (!storefrontApiKey) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title: STOREFRONT_API_KEY_TITLE,
            type: "publishable",
            created_by: "",
          },
        ],
      },
    });
    storefrontApiKey = result[0];
    increment(counts, "created");
  } else {
    increment(counts, "reused");
  }
  assertInvariant(
    Boolean(storefrontApiKey),
    "Storefront publishable API key could not be resolved",
  );
  assertInvariant(
    !storefrontApiKey.revoked_at,
    "Storefront publishable API key is revoked",
  );

  let apiKeyLinks = await listLinks<ApiKeySalesChannelLink>(
    remoteQuery,
    LINKS.PublishableApiKeySalesChannel,
    { api_key_id: storefrontApiKey.id },
    ["api_key_id", "sales_channel_id"],
  );
  if (
    !apiKeyLinks.some(
      (entry) => entry.sales_channel_id === defaultSalesChannel.id,
    )
  ) {
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: storefrontApiKey.id, add: [defaultSalesChannel.id] },
    });
    increment(counts, "created");
    apiKeyLinks = await listLinks<ApiKeySalesChannelLink>(
      remoteQuery,
      LINKS.PublishableApiKeySalesChannel,
      { api_key_id: storefrontApiKey.id },
      ["api_key_id", "sales_channel_id"],
    );
  } else {
    increment(counts, "reused");
  }
  logger.info(
    "[initial-data-seed] Storefront API key created/reused and linked",
  );

  const enabledPaymentProviders = await paymentService.listPaymentProviders(
    { is_enabled: true },
    { take: 100 },
  );
  const checkoutPaymentProviders = enabledPaymentProviders.filter(
    (provider) => provider.id !== "pp_system_default",
  );
  assertInvariant(
    checkoutPaymentProviders.length > 0,
    "no enabled project checkout payment provider is configured; configure one in medusa-config.ts (the Medusa system default is intentionally excluded)",
  );
  const paymentProviderIds = checkoutPaymentProviders
    .map((provider) => provider.id)
    .sort();

  const matchingRegions = await regionService.listRegions(
    { name: IRAN_REGION_NAME, currency_code: IRR_CURRENCY_CODE },
    { relations: ["countries"], take: 2 },
  );
  assertInvariant(
    matchingRegions.length <= 1,
    `found duplicate Iran regions using currency ${IRR_CURRENCY_CODE}`,
  );
  let iranRegion = matchingRegions[0];
  if (!iranRegion) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: IRAN_REGION_NAME,
            currency_code: IRR_CURRENCY_CODE,
            countries: [IRAN_COUNTRY_CODE],
            payment_providers: paymentProviderIds,
          },
        ],
      },
    });
    iranRegion = result[0];
    increment(counts, "created");
  } else {
    const existingProviderLinks = await listLinks<RegionPaymentProviderLink>(
      remoteQuery,
      LINKS.RegionPaymentProvider,
      { region_id: iranRegion.id },
      ["region_id", "payment_provider_id"],
    );
    const existingCountryCodes = (iranRegion.countries ?? []).map(
      (country) => country.iso_2,
    );
    const needsUpdate =
      !sameStrings(existingCountryCodes, [IRAN_COUNTRY_CODE]) ||
      !sameStrings(
        existingProviderLinks.map((entry) => entry.payment_provider_id),
        paymentProviderIds,
      );

    if (needsUpdate) {
      const { result } = await updateRegionsWorkflow(container).run({
        input: {
          selector: { id: iranRegion.id },
          update: {
            name: IRAN_REGION_NAME,
            currency_code: IRR_CURRENCY_CODE,
            countries: [IRAN_COUNTRY_CODE],
            payment_providers: paymentProviderIds,
          },
        },
      });
      iranRegion = result[0];
      increment(counts, "updated");
    } else {
      increment(counts, "reused");
    }
  }
  assertInvariant(Boolean(iranRegion), "Iran region could not be resolved");
  logger.info("[initial-data-seed] Iran region created/reused");
  logger.info("[initial-data-seed] Payment providers linked");

  const iranTaxRegions = (
    await taxService.listTaxRegions(
      { country_code: IRAN_COUNTRY_CODE },
      { take: 100 },
    )
  ).filter((taxRegion) => !taxRegion.parent_id && !taxRegion.province_code);
  assertInvariant(
    iranTaxRegions.length <= 1,
    "found duplicate country-level Iran tax regions",
  );
  let iranTaxRegion = iranTaxRegions[0];
  if (!iranTaxRegion) {
    const enabledTaxProviders = await taxService.listTaxProviders(
      { is_enabled: true },
      { take: 100 },
    );
    const taxProvider =
      enabledTaxProviders.find((provider) => provider.id === "tp_system") ??
      enabledTaxProviders[0];
    assertInvariant(
      Boolean(taxProvider),
      "no enabled tax provider is available for the Iran tax region",
    );
    const { result } = await createTaxRegionsWorkflow(container).run({
      input: [
        {
          country_code: IRAN_COUNTRY_CODE,
          provider_id: taxProvider.id,
        },
      ],
    });
    iranTaxRegion = result[0];
    increment(counts, "created");
  } else {
    increment(counts, "reused");
  }
  assertInvariant(
    Boolean(iranTaxRegion),
    "Iran tax region could not be resolved",
  );
  logger.info("[initial-data-seed] Iran tax region created/reused");

  const vatRates = await taxService.listTaxRates(
    { code: IRAN_VAT_CODE },
    { take: 2 },
  );
  assertInvariant(
    vatRates.length <= 1,
    `found duplicate tax rates with code ${IRAN_VAT_CODE}`,
  );
  let vatRate = vatRates[0];
  if (!vatRate) {
    const { result } = await createTaxRatesWorkflow(container).run({
      input: [
        {
          tax_region_id: iranTaxRegion.id,
          name: "مالیات بر ارزش افزوده",
          code: IRAN_VAT_CODE,
          rate: IRAN_VAT_RATE,
          is_default: true,
        },
      ],
    });
    vatRate = result[0];
    increment(counts, "created");
  } else {
    assertInvariant(
      vatRate.tax_region_id === iranTaxRegion.id,
      `${IRAN_VAT_CODE} belongs to a different tax region`,
    );
    if (
      vatRate.name !== "مالیات بر ارزش افزوده" ||
      vatRate.rate !== IRAN_VAT_RATE ||
      !vatRate.is_default
    ) {
      const { result } = await updateTaxRatesWorkflow(container).run({
        input: {
          selector: { id: vatRate.id },
          update: {
            name: "مالیات بر ارزش افزوده",
            code: IRAN_VAT_CODE,
            rate: IRAN_VAT_RATE,
            is_default: true,
          },
        },
      });
      vatRate = result[0];
      increment(counts, "updated");
    } else {
      increment(counts, "reused");
    }
  }
  logger.info("[initial-data-seed] Default VAT 10% created/reused");

  const defaultShippingProfiles = await fulfillmentService.listShippingProfiles(
    { type: "default" },
    { take: 2 },
  );
  assertInvariant(
    defaultShippingProfiles.length <= 1,
    `expected at most one default shipping profile, found ${defaultShippingProfiles.length}`,
  );
  let defaultShippingProfile = defaultShippingProfiles[0];
  if (!defaultShippingProfile) {
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: {
        data: [{ name: DEFAULT_SHIPPING_PROFILE_NAME, type: "default" }],
      },
    });
    defaultShippingProfile = result[0];
    increment(counts, "created");
  } else if (defaultShippingProfile.name !== DEFAULT_SHIPPING_PROFILE_NAME) {
    const { result } = await updateShippingProfilesWorkflow(container).run({
      input: {
        selector: { id: defaultShippingProfile.id },
        update: { name: DEFAULT_SHIPPING_PROFILE_NAME, type: "default" },
      },
    });
    defaultShippingProfile = result[0];
    increment(counts, "updated");
  } else {
    increment(counts, "reused");
  }
  assertInvariant(
    Boolean(defaultShippingProfile),
    "default shipping profile could not be resolved",
  );
  logger.info("[initial-data-seed] Default shipping profile created/reused");

  const matchingStockLocations = await stockLocationService.listStockLocations(
    { name: MAIN_LOCATION_NAME },
    { relations: ["address"], take: 2 },
  );
  assertInvariant(
    matchingStockLocations.length <= 1,
    `found duplicate stock locations named ${MAIN_LOCATION_NAME}`,
  );
  let mainStockLocation = matchingStockLocations[0];
  if (!mainStockLocation) {
    const { result } = await createStockLocationsWorkflow(container).run({
      input: {
        locations: [
          {
            name: MAIN_LOCATION_NAME,
            address: {
              address_1: "ایران",
              country_code: IRAN_COUNTRY_CODE,
            },
          },
        ],
      },
    });
    mainStockLocation = result[0];
    increment(counts, "created");
  } else if (
    mainStockLocation.address?.address_1 !== "ایران" ||
    mainStockLocation.address?.country_code.toLowerCase() !== IRAN_COUNTRY_CODE
  ) {
    mainStockLocation = await stockLocationService.updateStockLocations(
      mainStockLocation.id,
      {
        name: MAIN_LOCATION_NAME,
        address: {
          address_1: "ایران",
          country_code: IRAN_COUNTRY_CODE,
        },
      },
    );
    increment(counts, "updated");
  } else {
    increment(counts, "reused");
  }
  assertInvariant(
    Boolean(mainStockLocation),
    "main stock location could not be resolved",
  );
  logger.info("[initial-data-seed] Main stock location created/reused");

  let salesChannelLocationLinks = await listLinks<SalesChannelLocationLink>(
    remoteQuery,
    LINKS.SalesChannelLocation,
    { location_id: mainStockLocation.id },
    ["sales_channel_id", "location_id"],
  );
  if (
    !salesChannelLocationLinks.some(
      (entry) => entry.sales_channel_id === defaultSalesChannel.id,
    )
  ) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: mainStockLocation.id, add: [defaultSalesChannel.id] },
    });
    increment(counts, "created");
    salesChannelLocationLinks = await listLinks<SalesChannelLocationLink>(
      remoteQuery,
      LINKS.SalesChannelLocation,
      { location_id: mainStockLocation.id },
      ["sales_channel_id", "location_id"],
    );
  } else {
    increment(counts, "reused");
  }
  logger.info("[initial-data-seed] Sales channel location link verified");

  const fulfillmentProviders =
    await fulfillmentService.listFulfillmentProviders({}, { take: 100 });
  const fulfillmentProvider =
    fulfillmentProviders.find((provider) => provider.id.includes("manual")) ??
    [...fulfillmentProviders].sort((left, right) =>
      left.id.localeCompare(right.id),
    )[0];
  assertInvariant(
    Boolean(fulfillmentProvider),
    "no fulfillment provider is configured; configure one before running the seed",
  );
  logger.info(
    `[initial-data-seed] Fulfillment provider resolved: ${fulfillmentProvider.id}`,
  );

  let locationProviderLinks = await listLinks<LocationFulfillmentProviderLink>(
    remoteQuery,
    LINKS.LocationFulfillmentProvider,
    { stock_location_id: mainStockLocation.id },
    ["stock_location_id", "fulfillment_provider_id"],
  );
  if (
    !locationProviderLinks.some(
      (entry) => entry.fulfillment_provider_id === fulfillmentProvider.id,
    )
  ) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: mainStockLocation.id },
      [Modules.FULFILLMENT]: {
        fulfillment_provider_id: fulfillmentProvider.id,
      },
    });
    increment(counts, "created");
    locationProviderLinks = await listLinks<LocationFulfillmentProviderLink>(
      remoteQuery,
      LINKS.LocationFulfillmentProvider,
      { stock_location_id: mainStockLocation.id },
      ["stock_location_id", "fulfillment_provider_id"],
    );
  } else {
    increment(counts, "reused");
  }
  logger.info(
    "[initial-data-seed] Fulfillment provider location link verified",
  );

  const matchingFulfillmentSets = await fulfillmentService.listFulfillmentSets(
    { name: FULFILLMENT_SET_NAME, type: "shipping" },
    { take: 2 },
  );
  assertInvariant(
    matchingFulfillmentSets.length <= 1,
    `found duplicate shipping fulfillment sets named ${FULFILLMENT_SET_NAME}`,
  );
  let fulfillmentSet = matchingFulfillmentSets[0];
  if (!fulfillmentSet) {
    fulfillmentSet = await fulfillmentService.createFulfillmentSets({
      name: FULFILLMENT_SET_NAME,
      type: "shipping",
    });
    increment(counts, "created");
  } else {
    increment(counts, "reused");
  }
  logger.info("[initial-data-seed] Shipping fulfillment set created/reused");

  let locationFulfillmentSetLinks = await listLinks<LocationFulfillmentSetLink>(
    remoteQuery,
    LINKS.LocationFulfillmentSet,
    { stock_location_id: mainStockLocation.id },
    ["stock_location_id", "fulfillment_set_id"],
  );
  if (
    !locationFulfillmentSetLinks.some(
      (entry) => entry.fulfillment_set_id === fulfillmentSet.id,
    )
  ) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: mainStockLocation.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    });
    increment(counts, "created");
    locationFulfillmentSetLinks = await listLinks<LocationFulfillmentSetLink>(
      remoteQuery,
      LINKS.LocationFulfillmentSet,
      { stock_location_id: mainStockLocation.id },
      ["stock_location_id", "fulfillment_set_id"],
    );
  } else {
    increment(counts, "reused");
  }

  const matchingServiceZones = await fulfillmentService.listServiceZones(
    {
      name: IRAN_SERVICE_ZONE_NAME,
      fulfillment_set: { id: fulfillmentSet.id },
    },
    { relations: ["geo_zones"], take: 2 },
  );
  assertInvariant(
    matchingServiceZones.length <= 1,
    `found duplicate service zones named ${IRAN_SERVICE_ZONE_NAME}`,
  );
  let iranServiceZone: ServiceZoneDTO | undefined = matchingServiceZones[0];
  if (!iranServiceZone) {
    const { result } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [
          {
            name: IRAN_SERVICE_ZONE_NAME,
            fulfillment_set_id: fulfillmentSet.id,
            geo_zones: [{ type: "country", country_code: IRAN_COUNTRY_CODE }],
          },
        ],
      },
    });
    iranServiceZone = result[0];
    increment(counts, "created");
  } else {
    const iranCountryGeoZones = iranServiceZone.geo_zones.filter(
      (geoZone) =>
        geoZone.type === "country" &&
        geoZone.country_code.toLowerCase() === IRAN_COUNTRY_CODE,
    );
    const serviceZoneNeedsUpdate =
      iranServiceZone.geo_zones.length !== 1 ||
      iranCountryGeoZones.length !== 1;
    if (serviceZoneNeedsUpdate) {
      const retainedGeoZone = iranCountryGeoZones[0];
      const { result } = await updateServiceZonesWorkflow(container).run({
        input: {
          selector: { id: iranServiceZone.id },
          update: {
            name: IRAN_SERVICE_ZONE_NAME,
            geo_zones: retainedGeoZone
              ? [{ id: retainedGeoZone.id }]
              : [{ type: "country", country_code: IRAN_COUNTRY_CODE }],
          },
        },
      });
      const geoZoneIdsToDelete = iranServiceZone.geo_zones
        .filter((geoZone) => geoZone.id !== retainedGeoZone?.id)
        .map((geoZone) => geoZone.id);
      if (geoZoneIdsToDelete.length) {
        await fulfillmentService.deleteGeoZones(geoZoneIdsToDelete);
      }
      iranServiceZone = result[0];
      increment(counts, "updated");
    } else {
      increment(counts, "reused");
    }
  }
  assertInvariant(
    Boolean(iranServiceZone),
    "Iran service zone could not be resolved",
  );
  logger.info("[initial-data-seed] Iran service zone created/reused");

  const matchingShippingOptions = await fulfillmentService.listShippingOptions(
    { name: FREE_SHIPPING_OPTION_NAME },
    { relations: ["type", "rules"], take: 2 },
  );
  assertInvariant(
    matchingShippingOptions.length <= 1,
    `found duplicate shipping options named ${FREE_SHIPPING_OPTION_NAME}`,
  );
  let freeShippingOption = matchingShippingOptions[0];
  if (!freeShippingOption) {
    const { result } = await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: FREE_SHIPPING_OPTION_NAME,
          price_type: "flat",
          service_zone_id: iranServiceZone.id,
          shipping_profile_id: defaultShippingProfile.id,
          provider_id: fulfillmentProvider.id,
          type: {
            label: FREE_SHIPPING_OPTION_NAME,
            description: "ارسال رایگان سفارش در سراسر ایران",
            code: FREE_SHIPPING_TYPE_CODE,
          },
          prices: [{ region_id: iranRegion.id, amount: 0 }],
          rules: [],
        },
      ],
    });
    freeShippingOption = result[0];
    increment(counts, "created");
  } else {
    const shippingOptionGraphResult = await query.graph({
      entity: "shipping_option",
      fields: [
        "id",
        "name",
        "price_type",
        "service_zone_id",
        "shipping_profile_id",
        "provider_id",
        "type.*",
        "rules.*",
        "prices.*",
        "prices.price_rules.*",
      ],
      filters: { id: freeShippingOption.id },
    });
    const shippingOptionGraphData = shippingOptionGraphResult.data;
    const currentOption = shippingOptionGraphData[0];
    const currentPrices = hasShippingOptionPrices(currentOption)
      ? currentOption.prices
      : [];
    const regionPrice = currentPrices.find((price) =>
      price.price_rules.some(
        (rule) =>
          rule.attribute === "region_id" && rule.value === iranRegion.id,
      ),
    );
    const shippingOptionNeedsUpdate =
      !currentOption ||
      currentOption.price_type !== "flat" ||
      currentOption.service_zone_id !== iranServiceZone.id ||
      currentOption.shipping_profile_id !== defaultShippingProfile.id ||
      currentOption.provider_id !== fulfillmentProvider.id ||
      currentOption.type?.code !== FREE_SHIPPING_TYPE_CODE ||
      currentOption.type?.label !== FREE_SHIPPING_OPTION_NAME ||
      currentOption.type?.description !== "ارسال رایگان سفارش در سراسر ایران" ||
      currentOption.rules.length !== 0 ||
      currentPrices.length !== 1 ||
      !regionPrice ||
      regionPrice.amount !== 0;

    if (shippingOptionNeedsUpdate) {
      await updateShippingOptionsWorkflow(container).run({
        input: [
          {
            id: freeShippingOption.id,
            name: FREE_SHIPPING_OPTION_NAME,
            price_type: "flat",
            service_zone_id: iranServiceZone.id,
            shipping_profile_id: defaultShippingProfile.id,
            provider_id: fulfillmentProvider.id,
            type: {
              label: FREE_SHIPPING_OPTION_NAME,
              description: "ارسال رایگان سفارش در سراسر ایران",
              code: FREE_SHIPPING_TYPE_CODE,
            },
            prices: [{ region_id: iranRegion.id, amount: 0 }],
            rules: [],
          },
        ],
      });
      freeShippingOption = (
        await fulfillmentService.listShippingOptions(
          { id: freeShippingOption.id },
          { relations: ["type", "rules"], take: 1 },
        )
      )[0];
      increment(counts, "updated");
    } else {
      increment(counts, "reused");
    }
  }
  assertInvariant(
    Boolean(freeShippingOption),
    "free shipping option could not be resolved",
  );
  logger.info("[initial-data-seed] Free shipping option created/reused");

  const storeBeforeDefaults = await storeService.retrieveStore(store.id, {
    relations: ["supported_currencies"],
  });
  const storeNeedsDefaults =
    storeBeforeDefaults.default_sales_channel_id !== defaultSalesChannel.id ||
    storeBeforeDefaults.default_region_id !== iranRegion.id ||
    storeBeforeDefaults.default_location_id !== mainStockLocation.id;
  if (storeNeedsDefaults) {
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: store.id },
        update: {
          name: "فروشگاه سرزمین پنجه ها",
          supported_currencies: [
            { currency_code: IRR_CURRENCY_CODE, is_default: true },
          ],
          default_sales_channel_id: defaultSalesChannel.id,
          default_region_id: iranRegion.id,
          default_location_id: mainStockLocation.id,
        },
      },
    });
    increment(counts, "updated");
  } else {
    increment(counts, "reused");
  }
  logger.info("[initial-data-seed] Store defaults configured");

  const finalStore = await storeService.retrieveStore(store.id, {
    relations: ["supported_currencies"],
  });
  const finalSalesChannels = await salesChannelService.listSalesChannels(
    { name: DEFAULT_SALES_CHANNEL_NAME },
    { take: 2 },
  );
  const finalRegions = await regionService.listRegions(
    { name: IRAN_REGION_NAME, currency_code: IRR_CURRENCY_CODE },
    { relations: ["countries"], take: 2 },
  );
  const finalTaxRegions = (
    await taxService.listTaxRegions(
      { country_code: IRAN_COUNTRY_CODE },
      { take: 100 },
    )
  ).filter((taxRegion) => !taxRegion.parent_id && !taxRegion.province_code);
  const finalVatRates = await taxService.listTaxRates(
    { code: IRAN_VAT_CODE },
    { take: 2 },
  );
  const finalProfiles = await fulfillmentService.listShippingProfiles(
    { type: "default" },
    { take: 2 },
  );
  const finalLocations = await stockLocationService.listStockLocations(
    { name: MAIN_LOCATION_NAME },
    { relations: ["address"], take: 2 },
  );
  const finalFulfillmentSets = await fulfillmentService.listFulfillmentSets(
    { name: FULFILLMENT_SET_NAME, type: "shipping" },
    { take: 2 },
  );
  const finalServiceZones = await fulfillmentService.listServiceZones(
    {
      name: IRAN_SERVICE_ZONE_NAME,
      fulfillment_set: { id: fulfillmentSet.id },
    },
    { relations: ["geo_zones"], take: 2 },
  );
  const finalShippingOptions = await fulfillmentService.listShippingOptions(
    { name: FREE_SHIPPING_OPTION_NAME },
    { relations: ["type", "rules"], take: 2 },
  );
  const finalShippingOptionGraphResult = await query.graph({
    entity: "shipping_option",
    fields: [
      "id",
      "name",
      "price_type",
      "service_zone_id",
      "shipping_profile_id",
      "provider_id",
      "type.*",
      "rules.*",
      "prices.*",
      "prices.price_rules.*",
    ],
    filters: { id: freeShippingOption.id },
  });
  const finalShippingOptionGraphData = finalShippingOptionGraphResult.data;
  const finalShippingOptionGraph = finalShippingOptionGraphData[0];
  const finalShippingOptionPrices = hasShippingOptionPrices(
    finalShippingOptionGraph,
  )
    ? finalShippingOptionGraph.prices
    : [];
  const finalPaymentProviderLinks = await listLinks<RegionPaymentProviderLink>(
    remoteQuery,
    LINKS.RegionPaymentProvider,
    { region_id: iranRegion.id },
    ["region_id", "payment_provider_id"],
  );
  const commerceCountsAfter = await getUnchangedCommerceCounts(
    productService,
    inventoryService,
    customerService,
    cartService,
    orderService,
  );

  assertInvariant(finalStore.name === "فروشگاه سرزمین پنجه ها", "store name is incorrect");
  assertInvariant(
    finalStore.supported_currencies?.length === 1 &&
      finalStore.supported_currencies[0]?.currency_code === IRR_CURRENCY_CODE &&
      finalStore.supported_currencies[0]?.is_default,
    "store currency configuration is not exclusively default IRR",
  );
  assertInvariant(
    finalStore.default_sales_channel_id === defaultSalesChannel.id,
    "store default sales channel is incorrect",
  );
  assertInvariant(
    finalStore.default_region_id === iranRegion.id,
    "store default region is incorrect",
  );
  assertInvariant(
    finalStore.default_location_id === mainStockLocation.id,
    "store default stock location is incorrect",
  );
  assertInvariant(
    finalSalesChannels.length === 1 && !finalSalesChannels[0]?.is_disabled,
    "default sales channel is missing, duplicated, or disabled",
  );
  assertInvariant(
    apiKeyLinks.some(
      (entry) => entry.sales_channel_id === defaultSalesChannel.id,
    ),
    "Storefront publishable API key is not linked to the default sales channel",
  );
  assertInvariant(
    finalRegions.length === 1,
    "Iran region is missing or duplicated",
  );
  assertInvariant(
    finalRegions[0]?.currency_code === IRR_CURRENCY_CODE &&
      sameStrings(
        (finalRegions[0]?.countries ?? []).map((country) => country.iso_2),
        [IRAN_COUNTRY_CODE],
      ),
    "Iran region currency or countries are incorrect",
  );
  assertInvariant(
    sameStrings(
      finalPaymentProviderLinks.map((entry) => entry.payment_provider_id),
      paymentProviderIds,
    ),
    "Iran region payment providers are incomplete",
  );
  assertInvariant(
    finalTaxRegions.length === 1,
    "Iran tax region is missing or duplicated",
  );
  assertInvariant(
    finalVatRates.length === 1 &&
      finalVatRates[0]?.tax_region_id === iranTaxRegion.id &&
      finalVatRates[0]?.rate === IRAN_VAT_RATE &&
      finalVatRates[0]?.is_default,
    "default Iran VAT rate is not exactly 10%",
  );
  assertInvariant(
    finalProfiles.length === 1 &&
      finalProfiles[0]?.id === defaultShippingProfile.id,
    "default shipping profile is missing or duplicated",
  );
  assertInvariant(
    finalLocations.length === 1 &&
      finalLocations[0]?.address?.country_code.toLowerCase() ===
        IRAN_COUNTRY_CODE,
    "main stock location is missing, duplicated, or outside Iran",
  );
  assertInvariant(
    salesChannelLocationLinks.some(
      (entry) => entry.sales_channel_id === defaultSalesChannel.id,
    ),
    "main stock location is not linked to the default sales channel",
  );
  assertInvariant(
    locationProviderLinks.some(
      (entry) => entry.fulfillment_provider_id === fulfillmentProvider.id,
    ),
    "main stock location is not linked to the fulfillment provider",
  );
  assertInvariant(
    finalFulfillmentSets.length === 1 &&
      locationFulfillmentSetLinks.some(
        (entry) => entry.fulfillment_set_id === finalFulfillmentSets[0]?.id,
      ),
    "shipping fulfillment set is missing, duplicated, or not linked to the main stock location",
  );
  assertInvariant(
    finalServiceZones.length === 1 &&
      finalServiceZones[0]?.geo_zones.length === 1 &&
      finalServiceZones[0]?.geo_zones[0]?.type === "country" &&
      finalServiceZones[0]?.geo_zones[0]?.country_code.toLowerCase() ===
        IRAN_COUNTRY_CODE,
    "Iran service zone must contain exactly one country geo zone for ir",
  );
  const finalRegionPrice = finalShippingOptionPrices.find((price) =>
    price.price_rules.some(
      (rule) => rule.attribute === "region_id" && rule.value === iranRegion.id,
    ),
  );
  assertInvariant(
    finalShippingOptions.length === 1 &&
      finalShippingOptionGraph?.name === FREE_SHIPPING_OPTION_NAME &&
      finalShippingOptionGraph.price_type === "flat" &&
      finalShippingOptionGraph.service_zone_id === iranServiceZone.id &&
      finalShippingOptionGraph.shipping_profile_id ===
        defaultShippingProfile.id &&
      finalShippingOptionGraph.provider_id === fulfillmentProvider.id &&
      finalShippingOptionGraph.type?.code === FREE_SHIPPING_TYPE_CODE &&
      finalShippingOptionGraph.rules.length === 0 &&
      finalShippingOptionPrices.length === 1 &&
      finalRegionPrice?.amount === 0,
    "free shipping option or its zero Iran-region price is invalid",
  );
  assertInvariant(
    JSON.stringify(commerceCountsAfter) ===
      JSON.stringify(commerceCountsBefore),
    `catalog, inventory, customer, cart, or order counts changed: before=${JSON.stringify(
      commerceCountsBefore,
    )}, after=${JSON.stringify(commerceCountsAfter)}`,
  );

  logger.info("[initial-data-seed] Final validation passed");
  logger.info(
    `[initial-data-seed] Summary created=${counts.created} reused=${counts.reused} updated=${counts.updated}`,
  );
  logger.info(
    `[initial-data-seed] Payment provider IDs: ${paymentProviderIds.join(", ")}`,
  );

  logger.info("[initial-data-seed] Running Iran location seed...");
  await seedIranLocations(container);
  logger.info("[initial-data-seed] Iran location seed completed.");

  logger.info("[initial-data-seed] Running product category seed...");
  await seedDogAndCatProductCategories(container);
  logger.info("[initial-data-seed] Product category seed completed.");
}
