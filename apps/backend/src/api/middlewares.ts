import {
  authenticate,
  defineMiddlewares,
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework/http";
import { retrieveTransformQueryConfig } from "@medusajs/medusa/api/store/carts/query-config";
import { StoreGetCartsCart } from "@medusajs/medusa/api/store/carts/validators";
import swaggerUi from "swagger-ui-express";

import { sepCheckoutResolutionInput, sepResolutionInput } from "../modules/payment-sep/operator-resolution";
import { createOpenApiDocument, isApiDocsEnabled } from "./openapi";
import { AdminCancelOrderToWallet } from "./admin/orders/[id]/cancel-to-wallet/validators";
import { StoreCancelOrderToWallet } from "./store/orders/[id]/cancel-to-wallet/validators";
import { StoreCompleteCartWithStoreCredit } from "./store/carts/[cart_id]/complete-with-store-credit/validators";
import { StoreRefreshCartPricing } from "./store/carts/[id]/refresh-pricing/validators";
import { StoreStartSepPayment } from "./store/carts/[cart_id]/sep-payment/validators";
import { StoreWalletTopUpInitiate } from "./store/wallet/top-up/initiate/validators";
import { StoreGetWalletTopUps } from "./store/wallet/top-ups/validators";
import { StoreGetWalletTransactions } from "./store/customers/me/wallet/transactions/validators";

// Development-only API documentation. Visit http://localhost:9000/swagger for
// Swagger UI or http://localhost:9000/api-docs for the full OpenAPI JSON.
// Docs are disabled outside development/local/test unless ENABLE_API_DOCS=true.
export default defineMiddlewares({
  routes: [
    {
      method: ["GET"],
      matcher: "/admin/rbac/policies/assignable",
      middlewares: [
        (req, _res, next) => {
          if (req.query.limit === undefined && req.query.offset === undefined) {
            req.query.limit = "1000";
            const queryConfig = (req as { queryConfig?: { pagination?: { take?: number } } }).queryConfig;
            if (queryConfig?.pagination) {
              queryConfig.pagination.take = 1000;
            }
          }
          next();
        },
      ],
    },
    {
      method: ["GET"],
      matcher: "/admin/sep-attempts/:id/original-resolution",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/admin/sep-attempts/:id/original-resolution",
      middlewares: [authenticate("user", ["session", "bearer"]), validateAndTransformBody(sepCheckoutResolutionInput)],
    },
    {
      method: ["GET"],
      matcher: "/admin/wallet-top-ups/:id/original-resolution",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/admin/wallet-top-ups/:id/original-resolution",
      middlewares: [authenticate("user", ["session", "bearer"]), validateAndTransformBody(sepResolutionInput)],
    },
    {
      method: ["GET"],
      matcher: "/admin/sep-shipment-worklist",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET"],
      matcher: "/admin/sep-attempts",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET"],
      matcher: "/admin/sep-attempts/:id",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET", "POST"],
      matcher: "/admin/sep-attempts/:id/creation-evidence",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET", "POST"],
      matcher: "/admin/sep-attempts/:id/settlement-reconciliation",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET", "POST"],
      matcher: "/admin/orders/:id/sep-shipment",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET"],
      matcher: "/admin/orders/:id/wallet-refund",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["GET"],
      matcher: "/admin/orders/:id/cancel-to-wallet",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/admin/orders/:id/cancel-to-wallet",
      middlewares: [
        authenticate("user", ["session", "bearer"]),
        validateAndTransformBody(AdminCancelOrderToWallet),
      ],
    },
    {
      method: ["GET"],
      matcher: "/admin/wallet-top-ups",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/admin/wallet-top-ups/:id/discrepancy-reviews",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/admin/wallet-top-ups/:id/discrepancy-reviews/:review_id/resolve",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      method: ["POST"],
      matcher: "/store/carts/:id/refresh-pricing",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }),
        validateAndTransformBody(StoreRefreshCartPricing),
        validateAndTransformQuery(StoreGetCartsCart, retrieveTransformQueryConfig),
      ],
    },
    {
      method: ["POST"],
      matcher: "/store/carts/:cart_id/sep-payment",
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StoreStartSepPayment),
        validateAndTransformQuery(StoreGetCartsCart, retrieveTransformQueryConfig),
      ],
    },
    {
      method: ["POST"],
      matcher: "/store/payment-collections/:id/payment-sessions",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }),
      ],
    },
    {
      method: ["GET"],
      matcher: "/store/payment/results/:result_id",
      middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })],
    },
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
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformQuery(StoreGetWalletTopUps, {
          defaults: [],
          isList: true,
        }),
      ],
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
        validateAndTransformQuery(StoreGetCartsCart, retrieveTransformQueryConfig),
      ],
    },
    {
      method: ["GET"],
      matcher: "/store/orders/:id/cancel-to-wallet",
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
});
