import { paymentProviderMode } from "../../../modules/payment-jibimo/config"
import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../../modules/payment-jibimo/utils"
import { ContainerRegistrationKeys, MedusaError, remoteQueryObjectFromString } from "@medusajs/framework/utils"
import type { GET as nativeGET } from "@medusajs/medusa/api/store/payment-providers/route"
import { sepCheckoutApiAmountBounds } from "../../../modules/payment-sep/amount-policy"
import { SEP_PROVIDER_ID } from "../../../modules/payment-sep/capture-state"
import { newFixtureSepPaymentsEnabled } from "../../../modules/payment-sep/fixture-gateway"
import { liveSepEnabled } from "../../../modules/payment-sep/jibimo-client"

export async function GET(...args: Parameters<typeof nativeGET>) {
  const [req, res] = args
  res.setHeader("Cache-Control", "no-store")
  const sepAvailable = newFixtureSepPaymentsEnabled() ||
    (liveSepEnabled() && process.env.SEP_LIVE_ADMISSION === "true" && process.env.SEP_ADMISSION_PAUSED !== "true")
  const excludedProviders = [
    ...(sepAvailable ? [] : [SEP_PROVIDER_ID]),
    ...(paymentProviderMode() === "disabled" ? [JIBIMO_PAYMENT_PROVIDER_ID] : []),
  ]
  // Filter the same regional link table before pagination so count and offsets
  // represent providers actually available for checkout.
  const regionId = req.filterableFields.region_id
  if (!regionId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You must provide the region_id to list payment providers")
  const filters: Record<string, unknown> = { region_id: regionId }
  if (excludedProviders.length) {
    filters.payment_provider_id = { $nin: excludedProviders }
  }
  const query = req.scope.resolve(ContainerRegistrationKeys.REMOTE_QUERY)
  const { rows, metadata } = await query(remoteQueryObjectFromString({
    entryPoint: "region_payment_provider",
    variables: { filters, ...req.queryConfig.pagination },
    fields: req.queryConfig.fields.map((field) => `payment_provider.${field}`),
  }))
  const sepBounds = sepCheckoutApiAmountBounds()
  res.json({
    payment_providers: rows.map((row: { payment_provider: { id?: string } & Record<string, unknown> }) => {
      const provider = row.payment_provider
      if (provider?.id === SEP_PROVIDER_ID) {
        return {
          ...provider,
          min_amount: sepBounds.min_amount,
          max_amount: sepBounds.max_amount,
        }
      }
      return provider
    }),
    count: metadata.count,
    offset: metadata.skip,
    limit: metadata.take,
  })
}
