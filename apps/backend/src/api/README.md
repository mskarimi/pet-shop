# Custom API routes

This directory uses Medusa filesystem routes (`<path>/route.ts`) and central middleware in `src/api/middlewares.ts`.

Project rules are canonical in [API conventions](../../docs/engineering/conventions.md) and [Swagger/OpenAPI](../../docs/api/swagger-openapi.md). Keep routes thin; use middleware/Zod validation, explicit authentication and ownership checks, workflows/services for business effects, and synchronized OpenAPI metadata. Do not treat generic Medusa examples as project patterns.

See the [Medusa API route documentation](https://docs.medusajs.com/learn/fundamentals/api-routes) for framework syntax.
