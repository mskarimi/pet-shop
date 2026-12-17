import { z } from "zod"

export const STORE_WALLET_TOP_UP_DEFAULT_LIMIT = 20
export const STORE_WALLET_TOP_UP_MAX_LIMIT = 100

export const StoreGetWalletTopUps = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(STORE_WALLET_TOP_UP_MAX_LIMIT)
    .default(STORE_WALLET_TOP_UP_DEFAULT_LIMIT),
  offset: z.coerce.number().int().min(0).default(0),
})

export type StoreGetWalletTopUps = z.infer<typeof StoreGetWalletTopUps>
