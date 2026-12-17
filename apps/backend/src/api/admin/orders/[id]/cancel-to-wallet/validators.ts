import { z } from "zod"

export const AdminCancelOrderToWallet = z.object({
  reason: z.string().trim().max(255).optional(),
})

export type AdminCancelOrderToWalletInput = z.infer<typeof AdminCancelOrderToWallet>
