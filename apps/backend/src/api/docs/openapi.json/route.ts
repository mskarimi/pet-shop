import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { createOpenApiDocument } from "../../openapi";

const isDocsEnabled = () =>
  ["development", "local"].includes(process.env.NODE_ENV || "development");

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  if (!isDocsEnabled()) {
    res.sendStatus(404);
    return;
  }

  res.json(createOpenApiDocument());
}
