import { z } from "zod"

export const StoreWalletTopUpInitiate = z.object({
  amount: z.number().int().positive().describe("Top-up amount in Rial (IRR minor backend unit used by this project)."),
})
