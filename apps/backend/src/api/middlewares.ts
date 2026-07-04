import { authenticate, defineMiddlewares, validateAndTransformBody } from "@medusajs/framework/http"
import swaggerUi from "swagger-ui-express"

import { createOpenApiDocument, isApiDocsEnabled } from "./openapi"
import { StoreCancelOrderToWallet } from "./store/orders/[id]/cancel-to-wallet/validators"
import { StoreApplyWallet } from "./store/carts/[cart_id]/wallet/apply/validators"

// Development-only API documentation. Visit http://localhost:9000/swagger for
// Swagger UI or http://localhost:9000/api-docs for the full OpenAPI JSON.
// Docs are disabled outside development/local/test unless ENABLE_API_DOCS=true.
export default defineMiddlewares({
  routes: [
    {
      method: ["GET"],
      matcher: "/store/customers/me/wallet",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/store/carts/:cart_id/wallet/apply",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StoreApplyWallet),
      ],
    },
    {
      method: ["DELETE"],
      matcher: "/store/carts/:cart_id/wallet/remove",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/store/orders/:id/cancel-to-wallet",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StoreCancelOrderToWallet),
      ],
    },
    ...(isApiDocsEnabled()
      ? [
        {
          matcher: "/swagger",
          middlewares: [
            ...swaggerUi.serve,
            swaggerUi.setup(createOpenApiDocument(), {
              explorer: true,
              swaggerOptions: {
                url: "/api-docs",
                persistAuthorization: false,
                displayRequestDuration: true,
              },
            }),
          ],
        },
      ]
    : []),
  ],
})
