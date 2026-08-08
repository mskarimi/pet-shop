import type {
  IApiKeyModuleService,
  ISalesChannelModuleService,
  IStoreModuleService,
  RemoteQueryFunction,
} from "@medusajs/framework/types";
import type { MedusaContainer } from "@medusajs/framework";
import { writeFileSync } from "node:fs";
import { ContainerRegistrationKeys, LINKS, Modules } from "@medusajs/framework/utils";
import { createApiKeysWorkflow, linkSalesChannelsToApiKeyWorkflow } from "@medusajs/medusa/core-flows";

const TITLE = "pet-shop-storefront";

export default async function bootstrapStorefrontPublishableKey({
  container,
}: {
  container: MedusaContainer;
}) {
  const storeService = container.resolve<IStoreModuleService>(Modules.STORE);
  const salesChannelService = container.resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL);
  const apiKeyService = container.resolve<IApiKeyModuleService>(Modules.API_KEY);
  const remoteQuery = container.resolve<RemoteQueryFunction>(ContainerRegistrationKeys.REMOTE_QUERY);
  const stores = await storeService.listStores({}, { take: 2 });
  if (stores.length !== 1 || !stores[0].default_sales_channel_id) {
    throw new Error(
      "exactly one store with a default sales channel is required; production commerce bootstrap is not part of deployment",
    );
  }
  const channels = await salesChannelService.listSalesChannels({ id: stores[0].default_sales_channel_id }, { take: 2 });
  if (channels.length !== 1 || channels[0].is_disabled) {
    throw new Error("the default sales channel is missing or disabled");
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
