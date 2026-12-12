import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getAuthenticatedCustomerId } from "../../../wallet-helpers"
import { initiateWalletTopUpWorkflow } from "../../../../../workflows/wallet/initiate-top-up"
import type { StoreWalletTopUpInitiate } from "./validators"
import type { z } from "zod"

type InitiateBody = z.infer<typeof StoreWalletTopUpInitiate>

export async function POST(req: MedusaRequest<InitiateBody>, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as unknown as { auth_context?: { actor_id?: string } })
  const body = (req.validatedBody ?? req.body ?? {}) as Partial<InitiateBody>

  res.setHeader("Cache-Control", "no-store")
  const { result } = await initiateWalletTopUpWorkflow(req.scope).run({
    input: {
      customer_id: customerId,
      amount: Number(body.amount),
      method: body.method,
      idempotency_key: body.idempotency_key,
    },
  })
  res.status(result.status).json(result.body)
}
