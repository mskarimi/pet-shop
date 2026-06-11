import { defineMiddlewares } from "@medusajs/framework/http";
import swaggerUi from "swagger-ui-express";

import { createOpenApiDocument } from "./openapi";

const isDocsEnabled = () =>
  ["development", "local"].includes(process.env.NODE_ENV || "development");

// Visit http://localhost:9000/docs while running `pnpm --filter @dtc/backend dev`.
// The UI is development-only so generated API docs are not exposed from production builds.
export default defineMiddlewares({
  routes: isDocsEnabled()
    ? [
        {
          matcher: "/docs",
          middlewares: [
            ...swaggerUi.serve,
            swaggerUi.setup(createOpenApiDocument(), {
              explorer: true,
              swaggerOptions: {
                url: "/docs/openapi.json",
                persistAuthorization: false,
                displayRequestDuration: true,
              },
            }),
          ],
        },
      ]
    : [],
});
