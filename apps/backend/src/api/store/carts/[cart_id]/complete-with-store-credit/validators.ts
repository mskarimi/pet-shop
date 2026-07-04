import { z } from "zod"

export const StoreCompleteCartWithStoreCredit = z.object({
  reason: z.string().max(255).optional(),
})
