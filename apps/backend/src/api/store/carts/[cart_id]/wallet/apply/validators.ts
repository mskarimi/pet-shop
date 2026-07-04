import { z } from "zod"

export const StoreApplyWallet = z.object({
  amount: z.number().positive().optional(),
}).strict()
