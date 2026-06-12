import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { createOpenApiDocument, isApiDocsEnabled } from "../openapi"

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  if (!isApiDocsEnabled()) {
    res.sendStatus(404)
    return
  }

  res.json(createOpenApiDocument())
}
