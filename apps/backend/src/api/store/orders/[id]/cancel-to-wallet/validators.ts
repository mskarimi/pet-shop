import { z } from "zod"

export const StoreCancelOrderToWallet = z.object({
  reason: z.string().trim().max(255).optional(),
})
