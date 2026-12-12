import { z } from "zod"

export const StoreWalletTopUpInitiate = z.object({
  amount: z.number().int().positive().describe("Top-up amount in Rial (IRR minor backend unit used by this project)."),
  method: z.enum(["sep", "mock"]).optional().describe("Payment method for wallet top-up ('sep' or development/test 'mock')."),
  idempotency_key: z
    .string()
    .trim()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9_.:-]+$/)
    .optional()
    .describe("Customer-scoped idempotency key required for SEP wallet top-up."),
})
