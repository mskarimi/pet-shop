import { z } from "zod"

export const StoreStartSepPayment = z.object({
  quote_revision: z.string().trim().min(1).max(128).optional(),
})
