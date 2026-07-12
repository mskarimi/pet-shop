import {
  authenticate,
  defineMiddlewares,
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework/http";
import swaggerUi from "swagger-ui-express";

import { createOpenApiDocument, isApiDocsEnabled } from "./openapi";
import { StoreCancelOrderToWallet } from "./store/orders/[id]/cancel-to-wallet/validators";
import { StoreCompleteCartWithStoreCredit } from "./store/carts/[cart_id]/complete-with-store-credit/validators";
import { StoreWalletTopUpInitiate } from "./store/wallet/top-up/initiate/validators";
import { StoreGetWalletTransactions } from "./store/customers/me/wallet/transactions/validators";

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
      method: ["GET"],
      matcher: "/store/customers/me/wallet/transactions",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformQuery(StoreGetWalletTransactions, {
          defaults: [
            "id",
            "account_id",
            "amount",
            "type",
            "reference",
            "reference_id",
            "note",
            "metadata",
            "created_at",
          ],
          isList: true,
        }),
      ],
    },
    {
      method: ["POST"],
      matcher: "/store/wallet/top-up/initiate",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StoreWalletTopUpInitiate),
      ],
    },
    {
      method: ["GET"],
      matcher: "/store/wallet/top-ups",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      method: ["GET"],
      matcher: "/store/wallet/top-up/:id",
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/store/carts/:cart_id/complete-with-store-credit",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StoreCompleteCartWithStoreCredit),
      ],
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
});
