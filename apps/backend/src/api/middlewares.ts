import { defineMiddlewares } from "@medusajs/framework/http"
import swaggerUi from "swagger-ui-express"

import { createOpenApiDocument, isApiDocsEnabled } from "./openapi"

// Development-only API documentation. Visit http://localhost:9000/swagger for
// Swagger UI or http://localhost:9000/api-docs for the full OpenAPI JSON.
// Docs are disabled outside development/local/test unless ENABLE_API_DOCS=true.
export default defineMiddlewares({
  routes: isApiDocsEnabled()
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
    : [],
})
