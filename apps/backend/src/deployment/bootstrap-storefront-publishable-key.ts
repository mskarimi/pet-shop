// Deployment-only: intentionally outside Medusa's auto-run migration script discovery.
import type {
  IApiKeyModuleService,
  ISalesChannelModuleService,
  IStoreModuleService,
  RemoteQueryFunction,
} from "@medusajs/framework/types";
import type { MedusaContainer } from "@medusajs/framework";
import { writeFileSync } from "node:fs";
import { ContainerRegistrationKeys, LINKS, Modules } from "@medusajs/framework/utils";
import {
  createApiKeysWorkflow,
  createSalesChannelsWorkflow,
  createStoresWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows";

const TITLE = "pet-shop-storefront";
const STORE_NAME = "فروشگاه سرزمین پنجه ها";
const SALES_CHANNEL_NAME = "فروشگاه آنلاین";
const SALES_CHANNEL_DESCRIPTION = "کانال فروش پیش‌فرض فروشگاه آنلاین";

export default async function bootstrapStorefrontPublishableKey({
  container,
}: {
  container: MedusaContainer;
}) {
  const storeService = container.resolve<IStoreModuleService>(Modules.STORE);
  const salesChannelService = container.resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL);
  const apiKeyService = container.resolve<IApiKeyModuleService>(Modules.API_KEY);
  const remoteQuery = container.resolve<RemoteQueryFunction>(ContainerRegistrationKeys.REMOTE_QUERY);
  const stores = await storeService.listStores({}, { take: 2, relations: ["supported_currencies"] });
  if (stores.length > 1) {
    throw new Error("ambiguous Medusa Store: expected at most one Store");
  }
  let store = stores[0];
  if (!store) {
    const { result } = await createStoresWorkflow(container).run({
      input: { stores: [{ name: STORE_NAME, supported_currencies: [{ currency_code: "irr", is_default: true }] }] },
    });
    store = result[0];
  }
  const channels = await salesChannelService.listSalesChannels({ name: SALES_CHANNEL_NAME }, { take: 2 });
  if (channels.length > 1) throw new Error("ambiguous deployment-managed default Sales Channel");
  let channel = channels[0];
  if (!channel) {
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: { salesChannelsData: [{ name: SALES_CHANNEL_NAME, description: SALES_CHANNEL_DESCRIPTION, is_disabled: false }] },
    });
    channel = result[0];
  } else if (channel.is_disabled || channel.description !== SALES_CHANNEL_DESCRIPTION) {
    channel = await salesChannelService.updateSalesChannels(channel.id, { description: SALES_CHANNEL_DESCRIPTION, is_disabled: false });
  }
  if (!channel || channel.is_disabled) throw new Error("deployment-managed default Sales Channel is unavailable");
  if (store.default_sales_channel_id !== channel.id) {
    const { result } = await updateStoresWorkflow(container).run({
      input: { selector: { id: store.id }, update: { default_sales_channel_id: channel.id } },
    });
    store = result[0];
  }
  const keys = await apiKeyService.listApiKeys({ title: TITLE, type: "publishable" }, { take: 2 });
  if (keys.length > 1) {
    throw new Error("multiple deployment-managed storefront publishable keys exist");
  }
  let key = keys[0];
  if (!key) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [{ title: TITLE, type: "publishable", created_by: "" }],
      },
    });
    key = result[0];
  }
  if (key.revoked_at) {
    throw new Error("the deployment-managed storefront publishable key is revoked");
  }
  const links: Array<{ api_key_id: string; sales_channel_id: string }> = await remoteQuery({
    service: LINKS.PublishableApiKeySalesChannel,
    args: [{ name: "filters", value: { api_key_id: key.id } }],
    fields: ["api_key_id", "sales_channel_id"],
  });
  if (!links.some((link) => link.sales_channel_id === channels[0].id)) {
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: key.id, add: [channels[0].id] },
    });
  }
  const outputFile = process.env.DEPLOYMENT_PUBLISHABLE_KEY_FILE;
  if (!outputFile) throw new Error("DEPLOYMENT_PUBLISHABLE_KEY_FILE is required");
  writeFileSync(outputFile, key.token, { encoding: "utf8", mode: 0o600 });
}
