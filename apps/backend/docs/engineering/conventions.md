# Medusa conventions

- Routes export HTTP method functions and resolve services/workflows from `req.scope`.
- Put customer authentication and body transformation in `src/api/middlewares.ts`; custom financial handlers still validate actor ownership/state.
- Use zod validators beside routes. `req.validatedBody` is preferred with body fallback used by current handlers.
- Query related Medusa data through the query graph and request every field used. Use core flows such as `completeCartWorkflow`, `capturePaymentWorkflow`, `cancelOrdersStep`, and loyalty flows for effects.
- A module exports a token and service from `index.ts`, defines models under `models`, migrations under `migrations`, and is registered in `medusa-config.ts`.
- Provider ID layers differ: provider identifier `jibimo`, registered payment provider/session ID `pp_jibimo_jibimo`. Preserve the exact value expected by checkout.
- Public gateway callbacks validate transaction IDs and verification values themselves; they are not customer-authenticated.
- Never infer fulfillment from capture/order completion. Fulfillment is a separate Medusa state/effect.

Failure/idempotency must be designed around persistent state. The in-memory mock transaction map is development-only and is lost on process restart; payment sessions/custom records are the recoverable evidence.
