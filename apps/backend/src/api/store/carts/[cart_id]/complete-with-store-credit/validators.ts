import { z } from "zod"

export const StoreCompleteCartWithStoreCredit = z.object({
  reason: z.string().max(255).optional(),
  quote_revision: z.string().trim().min(1).max(128).optional(),
})
