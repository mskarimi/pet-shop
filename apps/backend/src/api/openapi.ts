import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"

import { z } from "zod"
import { AdminOrderCreateFulfillment, AdminOrderCreateShipment } from "@medusajs/medusa/api/admin/orders/validators"
import { AdminCreateFulfillment, AdminCreateShipment } from "@medusajs/medusa/api/admin/fulfillments/validators"
import { AdminCreateWorkflowsRun } from "@medusajs/medusa/api/admin/workflows-executions/validators"

type HttpMethod = "get" | "post" | "put" | "patch" | "delete" | "options" | "head"

type JsonSchema = Record<string, unknown>

type OpenApiOperation = {
  tags: string[]
  summary: string
  description: string
  operationId?: string
  parameters?: unknown[]
  requestBody?: unknown
  security?: Array<Record<string, string[]>>
  responses: Record<string, unknown>
  "x-schemaNotes"?: string[]
}

type OpenApiDocument = {
  openapi: string
  info: {
    title: string
    version: string
    description: string
  }
  servers: Array<{ url: string; description: string }>
  externalDocs: { description: string; url: string }
  tags: Array<{
    name: string
    description: string
    externalDocs?: { url: string }
  }>
  paths: Record<string, Partial<Record<HttpMethod, OpenApiOperation>>>
  components: {
    schemas: Record<string, JsonSchema>
    securitySchemes: Record<string, unknown>
  }
  "x-generatedBy": string
  "x-generationNotes": string[]
}

type RouteRoot = {
  root: string
  source: string
  custom: boolean
}

type MiddlewareMetadata = {
  matcher: string
  methods: string[]
  bodySchema?: JsonSchema
  querySchema?: JsonSchema
  auth?: Array<{
    actor: string
    methods: string[]
    options?: Record<string, unknown>
  }>
  schemaNotes?: string[]
}

const nodeRequire = createRequire(__filename)

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const
const METHOD_EXPORT_PATTERN =
  /exports\.(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*=|export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*\(|export\s+const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*(?::\s*typeof\s+\w+\s*)?=|export\s*\{\s*(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*\}/g

const requestOtpSchema = z.object({
  phone: z.string().min(1).describe("Customer mobile phone number."),
})

const verifyOtpSchema = requestOtpSchema.extend({
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .describe("Six digit one-time password."),
})

const successResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
})

const cancelOrderToWalletInputSchema = z.object({
  reason: z.string().max(255).optional().describe("Optional customer/admin-readable cancellation reason."),
})

const completeCartWithStoreCreditInputSchema = z.object({
  reason: z.string().max(255).optional().describe("Optional audit/debug reason. Defaults to wallet_payment."),
  quote_revision: z.string().trim().min(1).max(128).optional().describe("Reviewed cart quote revision required for new wallet checkout submissions."),
})

const startSepPaymentInputSchema = z.object({
  quote_revision: z.string().trim().min(1).max(128).optional().describe("Reviewed cart quote revision required for new SEP payment submissions."),
})

const otpCustomerSchema = z.object({
  id: z.string(),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  has_account: z.boolean().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
})

const verifyOtpResponseSchema = z.object({
  token: z.string().describe("Customer JWT created after a successful OTP verification."),
  customer: otpCustomerSchema,
})

const paymentResultStatusSchema = {
  type: "string",
  enum: ["success", "failed", "canceled", "expired", "pending", "unknown", "wallet_credited", "review", "unpaid"],
}

const mockJibimoStatusSchema = {
  type: "string",
  enum: ["success", "failed", "canceled", "expired"],
}

export const isApiDocsEnabled = () => {
  const nodeEnv = process.env.NODE_ENV || "development"

  return process.env.ENABLE_API_DOCS === "true" || ["development", "local", "test"].includes(nodeEnv)
}

const sanitizeJsonSchema = (schema: unknown): unknown => {
  if (Array.isArray(schema)) {
    return schema.map(sanitizeJsonSchema)
  }

  if (!schema || typeof schema !== "object") {
    return schema
  }

  return Object.fromEntries(
    Object.entries(schema as Record<string, unknown>)
      .filter(([key]) => key !== "$schema")
      .map(([key, value]) => [key, sanitizeJsonSchema(value)]),
  )
}

const zodToJsonSchema = (schema: z.ZodTypeAny, unrepresentable: "throw" | "any" = "throw"): JsonSchema => {
  return sanitizeJsonSchema(z.toJSONSchema(schema, { io: "input", unrepresentable })) as JsonSchema
}

const getMedusaVersion = () => {
  const packageJsonPath = nodeRequire.resolve("@medusajs/medusa/package.json")
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as {
    version?: string
  }

  return packageJson.version ?? "unknown"
}

const getMedusaApiPath = () => {
  const medusaPackagePath = nodeRequire.resolve("@medusajs/medusa/package.json")

  return path.join(path.dirname(medusaPackagePath), "dist", "api")
}

const getLoyaltyPluginApiPath = () => {
  const loyaltyPackagePath = nodeRequire.resolve("@medusajs/loyalty-plugin/package.json")

  return path.join(path.dirname(loyaltyPackagePath), ".medusa", "server", "src", "api")
}

const getRouteRoots = (): RouteRoot[] => {
  return [
    {
      root: getMedusaApiPath(),
      source: "Medusa core",
      custom: false,
    },
    {
      root: getLoyaltyPluginApiPath(),
      source: "@medusajs/loyalty-plugin",
      custom: false,
    },
    {
      root: path.join(process.cwd(), "src", "api"),
      source: "Application custom route",
      custom: true,
    },
  ]
}

const toOpenApiPath = (relativeDir: string) => {
  const normalized = relativeDir.split(path.sep).join("/")
  const withLeadingSlash = normalized.startsWith("/") ? normalized : `/${normalized}`

  return withLeadingSlash
    .replace(/\[([^\]]+)\]/g, "{$1}")
    .replace(/:([^/]+)/g, "{$1}")
    .replace(/\*$/, "")
}

const getRouteMethods = (routeFilePath: string) => {
  const source = fs.readFileSync(routeFilePath, "utf8")
  const methods = new Set<HttpMethod>()
  let match: RegExpExecArray | null

  METHOD_EXPORT_PATTERN.lastIndex = 0

  while ((match = METHOD_EXPORT_PATTERN.exec(source))) {
    const method = (match[1] || match[2] || match[3] || match[4]) as (typeof HTTP_METHODS)[number]

    methods.add(method.toLowerCase() as HttpMethod)
  }

  return methods
}

const scanRouteFiles = (root: string) => {
  if (!fs.existsSync(root)) {
    return [] as string[]
  }

  const routeFiles: string[] = []
  const stack = [root]

  while (stack.length) {
    const current = stack.pop()!

    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name)

      if (entry.isDirectory()) {
        stack.push(fullPath)
        continue
      }

      if (entry.isFile() && /^route\.(js|ts)$/.test(entry.name)) {
        routeFiles.push(fullPath)
      }
    }
  }

  return routeFiles
}

const getPathParameters = (apiPath: string) => {
  return Array.from(apiPath.matchAll(/\{([^}]+)\}/g)).map((match) => ({
    name: match[1],
    in: "path",
    required: true,
    schema: { type: "string" },
  }))
}

const getQueryParameters = (schema: JsonSchema) => {
  const properties = schema.properties
  const required = Array.isArray(schema.required) ? schema.required : []

  if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
    return [
      {
        name: "query",
        in: "query",
        required: false,
        style: "form",
        explode: true,
        schema,
        description: "Query parameters generated from the route's Medusa zod validator. Nested filters use Medusa's query serialization conventions.",
      },
    ]
  }

  return Object.entries(properties as Record<string, JsonSchema>).map(([name, propertySchema]) => ({
    name,
    in: "query",
    required: required.includes(name),
    style: propertySchema.type === "object" ? "deepObject" : "form",
    explode: true,
    schema: propertySchema,
    description:
      propertySchema.type === "object" ? "Generated from a Medusa zod query validator. Nested filters use Medusa's query serialization conventions." : "Generated from a Medusa zod query validator.",
  }))
}

const getTag = (apiPath: string, custom: boolean) => {
  if (apiPath.startsWith("/store/auth/otp")) {
    return "OTP"
  }

  if (apiPath.startsWith("/store/wallet/top-up") || apiPath.startsWith("/store/wallet/top-ups")) {
    return "Wallet Top Up"
  }

  if (apiPath.startsWith("/store/customers/me/wallet")) {
    return "Store Credit"
  }

  if (apiPath.startsWith("/store/customers")) {
    return "Customer"
  }

  if (apiPath.startsWith("/store/store-credit-accounts")) {
    return "Store Credit"
  }

  if (apiPath.startsWith("/admin/store-credit-accounts")) {
    return "Store Credit"
  }

  if (apiPath.startsWith("/store/carts")) {
    return "Cart"
  }

  if (apiPath.startsWith("/store/payment")) {
    return "Payment"
  }

  if (apiPath.startsWith("/store/locations")) {
    return "Location"
  }

  if (apiPath.startsWith("/payment/gateways") || apiPath.startsWith("/payment/wallet")) {
    return "Public gateway"
  }

  if (apiPath.startsWith("/store/products")) {
    return "Product"
  }

  if (apiPath.startsWith("/store/orders") || apiPath.startsWith("/admin/orders")) {
    return "Order"
  }

  if (apiPath.startsWith("/auth") || apiPath.includes("/auth/")) {
    return "Auth"
  }

  if (apiPath.startsWith("/admin")) {
    return custom ? "Admin API (custom)" : "Admin API"
  }

  return custom ? "Store API (custom)" : "Store API"
}

const getSecurity = (apiPath: string, middleware?: MiddlewareMetadata): Array<Record<string, string[]>> | undefined => {
  if (middleware?.auth?.length) {
    const auth = middleware.auth[0]
    const allowUnauthenticated = Boolean(auth.options?.allowUnauthenticated || auth.options?.allowUnregistered)

    if (allowUnauthenticated) {
      return undefined
    }

    if (auth.actor === "customer") {
      return [{ customerBearerAuth: [] }, { customerSession: [] }]
    }

    if (auth.actor === "user") {
      return [{ adminBearerAuth: [] }, { adminSession: [] }]
    }
  }

  if (
    apiPath.startsWith("/store/wallet/top-up") ||
    apiPath.startsWith("/store/wallet/top-ups") ||
    apiPath.startsWith("/store/customers/me/wallet") ||
    apiPath.startsWith("/store/store-credit-accounts") ||
    apiPath === "/store/carts/{id}/store-credits"
  ) {
    return [{ customerBearerAuth: [] }, { customerSession: [] }]
  }

  if (apiPath.startsWith("/admin")) {
    return [{ adminBearerAuth: [] }, { adminApiKey: [] }, { adminSession: [] }]
  }

  if (apiPath === "/store/payment/gateways/jibimo/initiate") {
    return [{ publishableApiKey: [] }]
  }

  return undefined
}

const createSchemaResponse = (description: string, schemaRef: string) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: schemaRef },
    },
  },
})

const createJsonRequestBody = (schema: JsonSchema | { $ref: string }) => ({
  required: true,
  content: {
    "application/json": {
      schema,
    },
  },
})

const createDefaultResponses = (apiPath: string, method: HttpMethod) => {
  const successStatus = method === "post" ? "200" : "200"

  return {
    [successStatus]: {
      description: "Successful response. Core Medusa response schemas are not inferred by this local generator unless a stable project-specific schema is available.",
    },
    "400": createSchemaResponse("Validation error.", "#/components/schemas/ErrorResponse"),
    "401": createSchemaResponse("Authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
    "403": createSchemaResponse("The authenticated principal is not allowed to access this resource.", "#/components/schemas/ErrorResponse"),
    "404": createSchemaResponse("Resource not found.", "#/components/schemas/ErrorResponse"),
    default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
  }
}

const adminDispatchSchemas: Record<string, () => z.ZodTypeAny> = {
  "/admin/fulfillments": () => AdminCreateFulfillment,
  "/admin/fulfillments/{id}/shipment": () => AdminCreateShipment,
  "/admin/orders/{id}/fulfillments": AdminOrderCreateFulfillment,
  "/admin/orders/{id}/fulfillments/{fulfillment_id}/shipments": AdminOrderCreateShipment,
}

const getManualOperation = (apiPath: string, method: HttpMethod): Partial<OpenApiOperation> | undefined => {
  if (apiPath === "/store/auth/otp/request" && method === "post") {
    return {
      tags: ["OTP", "Auth"],
      summary: "Request a customer OTP",
      description: "Starts the custom phone OTP flow. The request body schema is generated from the zod validator used by the route handler.",
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/RequestOtpInput",
      }),
      responses: {
        "200": createSchemaResponse("OTP request accepted.", "#/components/schemas/SuccessResponse"),
        "400": createSchemaResponse("Invalid or missing phone number.", "#/components/schemas/OtpAuthErrorResponse"),
        "429": createSchemaResponse("OTP request cooldown or rate limit exceeded.", "#/components/schemas/OtpAuthErrorResponse"),
        "502": createSchemaResponse("OTP SMS delivery failed.", "#/components/schemas/OtpAuthErrorResponse"),
        "503": createSchemaResponse("OTP delivery is intentionally disabled or unavailable.", "#/components/schemas/OtpAuthErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/OtpAuthErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/auth/otp/verify" && method === "post") {
    return {
      tags: ["OTP", "Auth"],
      summary: "Verify a customer OTP",
      description: "Completes the custom phone OTP flow and returns the stable response shape returned by the OTP service.",
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/VerifyOtpInput",
      }),
      responses: {
        "200": createSchemaResponse("OTP verified.", "#/components/schemas/VerifyOtpResponse"),
        "400": createSchemaResponse("Invalid, expired, consumed, or malformed OTP request.", "#/components/schemas/OtpAuthErrorResponse"),
        "429": createSchemaResponse("OTP verification rate limit exceeded.", "#/components/schemas/OtpAuthErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/OtpAuthErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/payment/gateways/jibimo/mock" && method === "get") {
    return {
      tags: ["Payment", "Public gateway"],
      summary: "Open the mock Jibimo gateway page",
      description:
        "Development-only mock gateway page used by the local Jibimo payment provider. It is disabled in production and when JIBIMO_MOCK_ENABLED=false. The page renders success, failed, and canceled callback actions for the provided mock transaction.",
      parameters: [
        {
          name: "trx",
          in: "query",
          required: true,
          schema: { type: "string", pattern: "^mock_jibimo_trx_" },
          description: "Mock Jibimo transaction id stored on the Medusa payment session.",
        },
      ],
      responses: {
        "200": {
          description: "HTML mock gateway page with success, failed, and canceled actions.",
          content: {
            "text/html": {
              schema: { type: "string" },
            },
          },
        },
        "400": {
          description: "Invalid or missing mock transaction id.",
          content: {
            "text/plain": {
              schema: {
                type: "string",
                example: "Invalid mock Jibimo transaction",
              },
            },
          },
        },
        "404": {
          description: "Mock gateway is disabled, unavailable, or no payment session exists for trx.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ErrorResponse" },
            },
            "text/plain": {
              schema: {
                type: "string",
                example: "Mock Jibimo transaction was not found",
              },
            },
          },
        },
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/payment/gateways/jibimo/callback" && method === "get") {
    return {
      tags: ["Payment", "Public gateway"],
      summary: "Handle mock Jibimo payment callback",
      description:
        "Validates the mock Jibimo callback, normalizes the mock verification result, completes the Medusa cart through the shared Jibimo completion pipeline on success, captures verified payments through Medusa's payment lifecycle without creating fulfillments, stores an idempotent payment result, and redirects to the storefront with only result_id. Public gateway routes do not require a publishable API key.",
      parameters: [
        {
          name: "trx",
          in: "query",
          required: true,
          schema: { type: "string", pattern: "^mock_jibimo_trx_" },
          description: "Mock Jibimo transaction id returned from requestPayment.",
        },
        {
          name: "mock_status",
          in: "query",
          required: true,
          schema: mockJibimoStatusSchema,
          description: "Mock verification outcome to simulate the gateway callback.",
        },
      ],
      responses: {
        "302": {
          description: "Redirects to the Storefront /payment-result route derived from STOREFRONT_PUBLIC_ORIGIN (with STOREFRONT_PAYMENT_RESULT_URL compatibility fallback) with result_id only.",
          headers: {
            Location: {
              schema: { type: "string", format: "uri" },
              description: "Storefront payment result URL containing only result_id.",
            },
          },
        },
        "400": createSchemaResponse("Missing or invalid trx/mock_status callback query parameters.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Payment session for trx was not found or the callback could not be verified.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/wallet/top-up/initiate" && method === "post") {
    return {
      tags: ["Wallet Top Up", "Store API (custom)"],
      summary: "Initiate a wallet top-up",
      description:
        "Customer-authenticated wallet top-up initiation. Supports explicit method='sep' with a customer-scoped idempotency_key (and configured Rial bounds), or legacy mock in development/test when mock payments are enabled. Returns an allowlisted top_up DTO without internal gateway links or raw verification metadata, and returns redirect_url on successful issuance.",
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/WalletTopUpInitiateInput",
      }),
      responses: {
        "200": createSchemaResponse("Top-up attempt plus optional payment redirect URL.", "#/components/schemas/WalletTopUpInitiateResponse"),
        "400": createSchemaResponse("Invalid amount, missing idempotency key, or out-of-bounds SEP amount (code='sep_amount_out_of_range').", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Customer authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("Method unavailable or customer ineligible for SEP wallet top-up.", "#/components/schemas/ErrorResponse"),
        "409": {
          description: "An original SEP attempt is unresolved, or the idempotency key was reused with a different method or amount.",
          content: { "application/json": { schema: { oneOf: [
            { $ref: "#/components/schemas/SepPaymentAttemptBlockedResponse" },
            {
              allOf: [
                { $ref: "#/components/schemas/ErrorResponse" },
                {
                  not: {
                    type: "object",
                    required: ["code"],
                    properties: {
                      code: { type: "string", enum: ["SEP_PAYMENT_ATTEMPT_BLOCKED"] },
                    },
                  },
                },
              ],
            },
          ] } } },
        },
        "429": createSchemaResponse("Wallet top-up initiation rate limit exceeded.", "#/components/schemas/ErrorResponse"),
        "502": createSchemaResponse("Gateway link issuance failed before a transaction or link was stored.", "#/components/schemas/WalletTopUpIssuanceFailedResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/payment/wallet/sep/callback" && method === "get") {
    return {
      tags: ["Wallet Top Up", "Public gateway"],
      summary: "Handle a SEP wallet top-up callback",
      description:
        "Public gateway callback for SEP wallet top-ups. Validates trx, enforces wallet_top_up ownership via sep_transaction_claim, signals wallet reconciliation, and redirects to /payment-result?type=wallet_top_up&top_up_id=... without trusting query parameters.",
      parameters: [
        {
          name: "trx",
          in: "query",
          required: true,
          schema: { type: "string" },
          description: "Bound SEP gateway transaction identifier.",
        },
      ],
      responses: {
        "302": {
          description: "Redirects to the Storefront /payment-result page with type=wallet_top_up and top_up_id.",
          headers: {
            Location: {
              schema: { type: "string", format: "uri" },
            },
          },
        },
        "400": createSchemaResponse("Invalid SEP transaction parameter.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("SEP wallet top-up unavailable or transaction not bound to wallet top-up.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/payment/wallet/jibimo/callback" && method === "get") {
    return {
      tags: ["Wallet Top Up", "Public gateway"],
      summary: "Handle a mock wallet top-up callback",
      description:
        "Public callback available in development and isolated tests with mock payments enabled. An exact gateway transaction ID identifies the top-up, and any supplied payment reference must match. This flow credits the customer's Rial wallet once. Replays recover the original ledger credit. Unresolved processing redirects with pending status.",
      parameters: [
        {
          name: "trx",
          in: "query",
          required: false,
          schema: { type: "string", pattern: "^mock_jibimo_trx_" },
          description: "Mock gateway transaction ID. Supply trx or transaction_id.",
        },
        {
          name: "transaction_id",
          in: "query",
          required: false,
          schema: { type: "string", pattern: "^mock_jibimo_trx_" },
          description: "Alias for trx used by gateway-style callbacks.",
        },
        {
          name: "reference",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Wallet top-up payment reference. payment_reference is also accepted by the implementation.",
        },
        {
          name: "payment_reference",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Alias for reference.",
        },
        {
          name: "mock_status",
          in: "query",
          required: false,
          schema: mockJibimoStatusSchema,
          description: "Mock verification outcome used by the local/mock Jibimo flow.",
        },
        {
          name: "status",
          in: "query",
          required: false,
          schema: mockJibimoStatusSchema,
          description: "Alias for mock_status used by gateway-style callbacks.",
        },
      ],
      responses: {
        "302": {
          description: "Redirects to the storefront /payment-result page with safe wallet top-up result parameters after backend verification/processing.",
          headers: {
            Location: {
              schema: { type: "string", format: "uri" },
              description: "Storefront /payment-result URL with type=wallet_top_up, status (success, failed, cancelled or pending), and known top_up_id and reference.",
            },
          },
        },
        "404": createSchemaResponse("Mock wallet top-up unavailable.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response before redirect.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/wallet/top-ups" && method === "get") {
    return {
      tags: ["Wallet Top Up", "Store API (custom)"],
      summary: "List authenticated customer wallet top-ups",
      description:
        "Customer-authenticated, paginated wallet top-up history endpoint (Cache-Control: no-store). Returns top-up attempts belonging to the signed-in customer, ordered newest first (created_at DESC, id DESC) before pagination, defaulting to limit=20 and offset=0 independently, using the safe allowlisted Store projection without payable links, raw provider payloads, or internal review data. Returns an empty top_ups array with count=0 when the customer has no recorded attempts. Amounts are integer Rial (irr).",
      parameters: [
        {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          description: "Maximum number of top-up attempts to return.",
        },
        {
          name: "offset",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 0, default: 0 },
          description: "Number of newest top-up attempts to skip.",
        },
      ],
      responses: {
        "200": createSchemaResponse(
          "Authenticated customer paginated wallet top-up history (empty top_ups array when no attempts exist).",
          "#/components/schemas/WalletTopUpsResponse",
        ),
        "400": createSchemaResponse("Invalid pagination query parameters.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Customer authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/wallet/top-up/{id}" && method === "get") {
    return {
      tags: ["Wallet Top Up", "Store API (custom)"],
      summary: "Get an authenticated customer wallet top-up",
      description:
        "Customer-authenticated wallet top-up read endpoint. Customers may only access their own independent top-up records; another customer's top-up returns an authorization error.",
      responses: {
        "200": createSchemaResponse("Wallet top-up response.", "#/components/schemas/WalletTopUpResponse"),
        "401": createSchemaResponse("Customer authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("The top-up belongs to another customer.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Top-up was not found.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/admin/orders/{id}/wallet-refund" && method === "get") {
    return {
      tags: ["Order", "Admin API (custom)"],
      summary: "Read verified wallet refund result and authoritative payment source for an order",
      description:
        "Requires Super Admin (*:*) or Medusa RBAC policy order:read. Read-only endpoint that resolves the order's authoritative payment source and verifies any completed cancellation audit against the original wallet credit, order, customer beneficiary, and SEP or wallet-debit payment evidence. Returns wallet_refund as null when pending, failed, missing, or mismatched.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      responses: {
        "200": createSchemaResponse(
          "Authoritative order payment source and verified completed wallet refund result (or null).",
          "#/components/schemas/AdminOrderWalletRefundResponse",
        ),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse(
          "Order read (order:read) permission is required.",
          "#/components/schemas/ErrorResponse",
        ),
        "404": createSchemaResponse("Order was not found.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/admin/orders/{id}/cancel-to-wallet" && method === "get") {
    return {
      tags: ["Order", "Admin API (custom)"],
      summary: "Check Admin order cancellation-to-wallet eligibility (SEP and fully wallet-paid)",
      description:
        "Requires Super Admin (*:*) or Medusa RBAC policy order:read plus the matching cancellation policy (order_cancellation_sep:cancel_to_wallet for SEP orders, order_cancellation_wallet:cancel_to_wallet for fully wallet-paid orders). Evaluates whether the order is eligible for a new cancellation to store credit (integer IRR), recoverable from an existing verified credit, completed (read-only), requires financial review, or unavailable with a reason.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      responses: {
        "200": createSchemaResponse(
          "Current Admin cancellation-to-wallet eligibility and recorded settlement state.",
          "#/components/schemas/AdminSepCancelToWalletEligibilityResponse",
        ),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse(
          "Order read (order:read) and the source-specific cancellation policy are required.",
          "#/components/schemas/ErrorResponse",
        ),
        "404": createSchemaResponse("Order was not found.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/admin/orders/{id}/cancel-to-wallet" && method === "post") {
    return {
      tags: ["Order", "Admin API (custom)"],
      summary: "Cancel an eligible SEP or fully wallet-paid order to wallet or resume/replay settlement",
      description:
        "Requires Super Admin (*:*) or Medusa RBAC policy order:read plus the matching cancellation policy (order_cancellation_sep:cancel_to_wallet for SEP orders, order_cancellation_wallet:cancel_to_wallet for fully wallet-paid orders). Rechecks the authoritative payment source server-side, derives the customer beneficiary and integer IRR refund amount from the order and captured SEP payment or original wallet checkout debit, records initiating actor attribution and cancellation reason (required for new cancellations), credits the customer wallet once using ledger reference order_cancellation_refund:{order_id}, cancels the order without sending a gateway refund request, resumes only unfinished steps when an original credit is verified, and returns recorded outcomes on completed replay without modifying original attribution.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/AdminCancelOrderToWalletInput",
      }),
      responses: {
        "200": createSchemaResponse(
          "Order canceled and wallet credit settled once (or recorded outcome replayed/resumed).",
          "#/components/schemas/AdminSepCancelToWalletResponse",
        ),
        "400": createSchemaResponse(
          "Order is ineligible (unsupported source, unpaid, mixed-source, fulfilled, or missing required cancellation reason).",
          "#/components/schemas/ErrorResponse",
        ),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse(
          "Order read (order:read) and the source-specific cancellation policy are required.",
          "#/components/schemas/ErrorResponse",
        ),
        "404": createSchemaResponse("Order was not found.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse(
          "Settlement is in progress or requires financial review.",
          "#/components/schemas/ErrorResponse",
        ),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/orders/{id}/cancel-to-wallet" && method === "get") {
    return {
      tags: ["Order", "Store API (custom)"],
      summary: "Check customer cancellation eligibility",
      security: [{ customerBearerAuth: [] }, { customerSession: [] }],
      responses: {
        "200": {
          description: "Current eligibility to cancel the order and receive a wallet credit.",
          content: { "application/json": { schema: {
            type: "object", required: ["eligible"], properties: { eligible: { type: "boolean" } },
          } } },
        },
        "400": createSchemaResponse("Order belongs to another customer.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Customer authentication is required.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Order was not found.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/orders/{id}/cancel-to-wallet" && method === "post") {
    return {
      tags: ["Order", "Store API (custom)"],
      summary: "Cancel a paid order and refund to wallet",
      description:
        "Customer-authenticated flow for canceling an eligible paid, unfulfilled order and crediting the eligible amount to the customer's loyalty store-credit wallet. Gateway-paid SEP and Jibimo orders are refunded to store credit, and Store Credit-paid orders restore the original debit with a new credit transaction. This endpoint does not refund the original payment gateway; wallet balance is handled by @medusajs/loyalty-plugin and the custom order-cancellation module only records audit/idempotency state.",
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/CancelOrderToWalletInput",
      }),
      responses: {
        "200": createSchemaResponse("Order canceled and wallet/store-credit refund credited once.", "#/components/schemas/CancelOrderToWalletResponse"),
        "400": createSchemaResponse("The order belongs to another customer or is ineligible for a wallet refund.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Customer authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Order was not found.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse("A cancellation-to-wallet request is already in progress or needs manual review to prevent duplicate wallet credit.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  const shipmentBody = method === "post" ? adminDispatchSchemas[apiPath]?.() : undefined
  if (shipmentBody) {
    return {
      description: apiPath === "/admin/fulfillments"
        ? "Create a standalone fulfillment. Line items must belong to the specified order. SEP fulfillment uses the order route."
        : "Run the native fulfillment or shipment operation after checking order settlement and applicable SEP shipment permission.",
      requestBody: createJsonRequestBody(zodToJsonSchema(shipmentBody, "any")),
      responses: {
        ...createDefaultResponses(apiPath, method),
        "400": createSchemaResponse("Invalid request or shipment permission denied.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse("The order is blocked by a settlement.", "#/components/schemas/ErrorResponse"),
      },
    }
  }

  if (apiPath === "/admin/workflows-executions/{workflow_id}/run" && method === "post") {
    return {
      description: "Run an Admin workflow. Dispatch and fulfillment update workflows require the dedicated guarded API.",
      requestBody: createJsonRequestBody(zodToJsonSchema(AdminCreateWorkflowsRun)),
      responses: {
        "200": { description: "Workflow execution acknowledged." },
        "400": createSchemaResponse("Invalid request or a restricted dispatch workflow.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
      },
    }
  }

  if (apiPath === "/admin/sep-shipment-worklist" && method === "get") {
    return {
      summary: "List SEP orders eligible for shipment",
      description: "Currently permitted SEP orders with dispatchable quantities. A bounded scan can return a short page. Continue while a cursor is present.",
      parameters: [
        { name: "cursor", in: "query", schema: { type: "string", pattern: "^ckad_[A-Za-z0-9]+$" } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
      ],
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      responses: {
        "200": {
          description: "Eligible SEP orders.",
          content: { "application/json": { schema: {
            type: "object", required: ["order_ids", "next_cursor"],
            properties: {
              order_ids: { type: "array", items: { type: "string" } },
              next_cursor: { type: "string", nullable: true },
            },
          } } },
        },
        "400": { description: "Invalid worklist filters." },
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
      },
    }
  }

  if (apiPath === "/admin/wallet-top-ups" && method === "get") {
    const nullableString = { type: "string", nullable: true }
    const nullableInteger = { type: "integer", nullable: true }
    const nullableDateTime = { type: "string", format: "date-time", nullable: true }
    const reviewSchema = {
      type: "object",
      required: [
        "id",
        "status",
        "discrepancy_key",
        "source",
        "summary",
        "decision_id",
        "decision_type",
        "approved_amount",
        "operator_id",
        "reason",
        "evidence_reference",
        "store_credit_account_id",
        "store_credit_transaction_id",
        "resolved_at",
        "created_at",
      ],
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: ["open", "insufficient_balance", "resolved_no_adjustment", "resolved_adjusted"] },
        discrepancy_key: { type: "string" },
        source: { type: "string" },
        summary: nullableString,
        decision_id: nullableString,
        decision_type: { type: "string", nullable: true, enum: ["no_adjustment", "credit", "debit", null] },
        approved_amount: nullableInteger,
        operator_id: nullableString,
        reason: nullableString,
        evidence_reference: nullableString,
        store_credit_account_id: nullableString,
        store_credit_transaction_id: nullableString,
        resolved_at: nullableDateTime,
        created_at: nullableDateTime,
      },
    }
    const topUpItemSchema = {
      type: "object",
      required: [
        "id",
        "customer_id",
        "amount",
        "currency_code",
        "gateway",
        "status",
        "issuance_state",
        "payment_reference",
        "gateway_transaction_id",
        "bank_tracking_code",
        "store_credit_account_id",
        "store_credit_transaction_id",
        "failure_reason",
        "verified_amount",
        "verified_at",
        "processed_at",
        "created_at",
        "reviews",
      ],
      properties: {
        id: { type: "string" },
        customer_id: { type: "string" },
        amount: { type: "integer", description: "Requested top-up amount in integer Rial (irr)." },
        currency_code: { type: "string" },
        gateway: { type: "string" },
        status: { type: "string", enum: ["pending", "processing", "succeeded", "failed", "cancelled"] },
        issuance_state: nullableString,
        payment_reference: { type: "string" },
        gateway_transaction_id: nullableString,
        bank_tracking_code: nullableString,
        store_credit_account_id: nullableString,
        store_credit_transaction_id: nullableString,
        failure_reason: nullableString,
        verified_amount: nullableInteger,
        verified_at: nullableDateTime,
        processed_at: nullableDateTime,
        created_at: nullableDateTime,
        reviews: { type: "array", items: reviewSchema },
      },
    }
    return {
      tags: ["Wallet Top Up", "Admin API (custom)"],
      summary: "List wallet top-ups and discrepancy reviews",
      description: "Database-filtered, bounded, deterministic Admin lookup of wallet top-ups (including attempts older than the latest 100), original loyalty credits, discrepancy review state, and whether the current admin user holds Medusa RBAC permission wallet_top_up_adjustment:review_and_adjust (or Super Admin *:*).",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      parameters: [
        { name: "q", in: "query", required: false, description: "Exact top-up ID, customer ID, payment reference, gateway transaction ID, bank tracking code, or ledger credit transaction ID.", schema: { type: "string", minLength: 1, maxLength: 128 } },
        { name: "status", in: "query", required: false, schema: { type: "string", enum: ["pending", "processing", "succeeded", "failed", "cancelled"] } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 50, default: 25 } },
        { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
      ],
      responses: {
        "200": {
          description: "Paginated wallet top-ups list with discrepancy reviews, can_adjust flag, and adjustment_access_message.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["top_ups", "count", "limit", "offset", "can_adjust", "adjustment_access_message"],
                properties: {
                  top_ups: { type: "array", items: topUpItemSchema },
                  count: { type: "integer", minimum: 0 },
                  limit: { type: "integer", minimum: 1, maximum: 50 },
                  offset: { type: "integer", minimum: 0 },
                  can_adjust: { type: "boolean" },
                  adjustment_access_message: nullableString,
                },
              },
            },
          },
        },
        "400": createSchemaResponse("Invalid wallet top-up query parameters.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/admin/wallet-top-ups/{id}/discrepancy-reviews" && method === "post") {
    return {
      tags: ["Wallet Top Up", "Admin API (custom)"],
      summary: "Open a manual discrepancy review on a wallet top-up",
      description: "Requires Medusa RBAC permission wallet_top_up_adjustment:review_and_adjust (or Super Admin *:*). Opens or deduplicates an active discrepancy review linked to the top-up.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      responses: {
        "200": { description: "Opened or existing active discrepancy review." },
        "400": createSchemaResponse("Invalid discrepancy review request.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("Wallet discrepancy adjustment permission (wallet_top_up_adjustment:review_and_adjust) required.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/admin/wallet-top-ups/{id}/discrepancy-reviews/{review_id}/resolve" && method === "post") {
    return {
      tags: ["Wallet Top Up", "Admin API (custom)"],
      summary: "Resolve a wallet top-up discrepancy review",
      description: "Requires Medusa RBAC permission wallet_top_up_adjustment:review_and_adjust (or Super Admin *:*). Records no_adjustment or posts a separate idempotent credit/debit adjustment without altering the original top-up credit. Insufficient balance on debit leaves the case open without partial debit.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      responses: {
        "200": { description: "Discrepancy review resolved or replayed identically." },
        "400": createSchemaResponse("Invalid resolution input.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("Wallet discrepancy adjustment permission (wallet_top_up_adjustment:review_and_adjust) required.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse("Insufficient balance for debit or conflicting decision replay.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (["/admin/sep-attempts/{id}/original-resolution", "/admin/wallet-top-ups/{id}/original-resolution"].includes(apiPath)) {
    const isCheckout = apiPath.startsWith("/admin/sep-attempts")
    const tags = [isCheckout ? "SEP Payments" : "Wallet Top Up"]
    const latestEvidenceSchema = {
      type: "object",
      nullable: true,
      required: ["call_id", "operation", "completed_at", "outcome", "state", "source"],
      properties: {
        call_id: { type: "string" },
        operation: { type: "string" },
        completed_at: { type: "string", format: "date-time", nullable: true },
        outcome: { type: "string", nullable: true },
        state: { type: "integer", nullable: true },
        source: { type: "string", nullable: true },
      },
    }
    const postVariants = [
      {
        type: "object",
        required: ["action"],
        additionalProperties: false,
        properties: { action: { type: "string", enum: ["recheck"] } },
      },
      {
        type: "object",
        required: ["action", "decision_id", "evidence_call_id", "reason"],
        additionalProperties: false,
        properties: {
          action: { type: "string", enum: ["approve", "reject"] },
          decision_id: { type: "string", format: "uuid" },
          evidence_call_id: { type: "string", minLength: 1, maxLength: 128 },
          reason: { type: "string", minLength: 1, maxLength: 500 },
        },
      },
      ...(isCheckout ? [{
        type: "object",
        required: ["action", "decision_id", "trx", "payable_link", "reason"],
        additionalProperties: false,
        properties: {
          action: { type: "string", enum: ["recover_ownership"] },
          decision_id: { type: "string", format: "uuid" },
          trx: { type: "string", minLength: 1, maxLength: 128 },
          payable_link: { type: "string", minLength: 1, maxLength: 512 },
          reason: { type: "string", minLength: 1, maxLength: 500 },
        },
      }] : []),
    ]
    if (method === "get") return {
      tags,
      summary: "Check original payment resolution permission",
      responses: {
        "200": {
          description: "Resolution grant and server-authoritative eligibility for this payment purpose.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: [
                  "can_resolve",
                  "legacy",
                  "is_open_review",
                  "can_recheck",
                  "can_approve",
                  "can_mark_unpaid",
                  "eligible_evidence_call_id",
                  "latest_evidence",
                  ...(isCheckout
                    ? ["ownership_review_required", "can_recover_ownership"]
                    : ["has_resolution_permission", "has_approve_permission", "access_message"]),
                ],
                properties: {
                  can_resolve: { type: "boolean" },
                  legacy: { type: "boolean" },
                  is_open_review: { type: "boolean" },
                  can_recheck: { type: "boolean" },
                  can_approve: { type: "boolean" },
                  can_mark_unpaid: { type: "boolean" },
                  eligible_evidence_call_id: { type: "string", nullable: true },
                  latest_evidence: latestEvidenceSchema,
                  ...(isCheckout
                    ? {
                        ownership_review_required: { type: "boolean" },
                        can_recover_ownership: { type: "boolean" },
                      }
                    : {
                        has_resolution_permission: { type: "boolean" },
                        has_approve_permission: { type: "boolean" },
                        access_message: { type: "string", nullable: true },
                      }),
                },
              },
            },
          },
        },
      },
    } satisfies Partial<OpenApiOperation>
    if (method === "post") return {
      tags,
      summary: "Recheck or resolve an original SEP payment",
      description: isCheckout
        ? "Requires the checkout original payment resolution grant (SEP_CHECKOUT_RESOLUTION_OPERATOR_IDS). Recheck records an Inquiry separately from automatic slots. Approval or rejection (Mark as unpaid / Cancel attempt) requires the latest completed, correlating operator Inquiry on the original attempt. Matching status 0 and state 0 qualify as expired unpaid only when the Inquiry started at least 11 minutes after recorded successful issuance. Correlated -3/-7/102 also qualify for unpaid rejection when no financial effect exists."
        : "Requires Medusa RBAC permission wallet_top_up_resolution:recheck_and_mark_unpaid for recheck and reject (Mark as unpaid / Cancel attempt), or Super Admin (*:*) for approve, recheck, and reject. Recheck records an Inquiry separately from automatic slots. Approval or rejection requires the latest completed, correlating operator Inquiry on the original attempt. Matching status 0 and state 0 qualify as expired unpaid only when the Inquiry started at least 11 minutes after recorded successful issuance. Correlated -3/-7/102 also qualify for unpaid rejection when no financial effect exists.",
      requestBody: createJsonRequestBody({ oneOf: postVariants }),
      responses: {
        "200": { description: "Recorded operator Inquiry.", content: { "application/json": { schema: {
          type: "object", required: ["evidence_call_id", "outcome", "state"],
          properties: { evidence_call_id: { type: "string" }, outcome: { type: "string", nullable: true },
            state: { type: "integer", nullable: true } },
        } } } },
        "204": { description: "Decision recorded or an identical decision replayed." },
        "400": createSchemaResponse("Invalid action body.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse(
          isCheckout
            ? "Original payment resolution permission required."
            : "Wallet top-up original resolution permission or Super Admin permission required.",
          "#/components/schemas/ErrorResponse",
        ),
        "404": createSchemaResponse("Payment attempt not found.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse("The attempt, evidence or Inquiry backoff prevents the action.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if ((apiPath === "/admin/sep-attempts" || apiPath === "/admin/sep-attempts/{id}") && method === "get") {
    const list = apiPath === "/admin/sep-attempts"
    const string = { type: "string" }
    const nullableString = { ...string, nullable: true }
    const dateTime = { ...string, format: "date-time" }
    const outcome = { ...string, enum: ["pending", "order_confirmed", "wallet_credited", "review", "failed", "unpaid"] }
    const object = (properties: Record<string, unknown>, nullable = false) => ({
      type: "object", properties, required: Object.keys(properties), ...(nullable && { nullable }),
    })
    const nullableInteger = { type: "integer", nullable: true }
    const nullableDateTime = { ...dateTime, nullable: true }
    const failureStage = { ...nullableString, enum: ["link_issuance", null] }
    const identifiers = {
      store_tracking_code: string, bank_tracking_code: nullableString, trx: nullableString,
      attempt_id: string, order_id: nullableString, order_display_id: nullableString,
      payment_id: nullableString, cart_id: string, wallet_reference: nullableString,
      wallet_transaction_id: nullableString, created_at: dateTime, last_activity_at: nullableDateTime,
      outcome, failure_stage: failureStage,
    }
    const observed = object({
      operation: nullableString, requested_at: nullableDateTime,
      observed_at: nullableDateTime, http_status: nullableInteger,
      status: nullableInteger, state: nullableInteger, trx: nullableString, terminal: nullableString,
      amount: nullableInteger, bank_tracking_code: nullableString, outcome: nullableString,
      classification: nullableString,
      comparison: { ...string, enum: ["match", "mismatch", "insufficient_evidence"] },
      mismatches: { type: "array", items: object({
        field: string,
        expected: { oneOf: [string, { type: "integer" }] },
        observed: { oneOf: [string, { type: "integer" }] },
      }) },
    }, true)
    const creationFailureSchema = object({
      requested_at: nullableDateTime, observed_at: nullableDateTime, http_status: nullableInteger,
      outcome: nullableString, failure_category: nullableString,
      request_not_sent: { type: "boolean", nullable: true },
    }, true)
    const observedCall = { call_id: string, value: observed }
    const detail = object({
      ...identifiers,
      expected: object({
        trx: nullableString, amount: nullableInteger, terminal: nullableString,
        currency: string, bank_tracking_code: nullableString,
      }),
      creation_failure: creationFailureSchema,
      confirmation: object({ ...observedCall, call_id: nullableString,
        source: { ...string, enum: ["recorded", "legacy"] },
      }, true),
      latest_inquiry: object(observedCall, true),
      shipment_inquiry: object(observedCall, true),
      shipment: object({
        eligible: { type: "boolean" }, reason: nullableString,
        basis: { ...nullableString, enum: ["inquiry", "manual_approval", null] }, decision_call_id: nullableString,
      }, true),
      operator_evidence: { type: "object", nullable: true, additionalProperties: true },
      history: { type: "array", items: object({
        call_id: string, operation: { ...string, enum: ["verify", "inquire"] },
        requested_at: dateTime, completed_at: nullableDateTime, evidence: observed,
      }) },
      history_total: { type: "integer" },
      history_limit: { type: "integer" },
    })
    return {
      summary: list ? "Search SEP payment attempts" : "Read sanitized SEP attempt evidence",
      description: list ? "Exactly match an identifier or order_id as written. Use the returned cursor to continue an unchanged query." :
        "Read payment confirmation, recorded inquiries, operator evidence and the backend shipment decision.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      ...(list && {
        parameters: Object.entries({
          q: { ...string, minLength: 1, maxLength: 128 },
          order_id: { ...string, minLength: 1, maxLength: 128 },
          cursor: { ...string, minLength: 1, maxLength: 128 },
          created_from: dateTime, created_to: dateTime, outcome,
          discrepancy: { ...string, enum: ["mismatch", "clear"] },
        }).map(([name, schema]) => ({ name, in: "query", required: false, schema })),
      }),
      responses: {
        "200": { description: list ? "Matching SEP attempts." : "SEP attempt evidence.",
          content: { "application/json": { schema: list ? object({
            attempts: { type: "array", items: object({
              ...identifiers, amount: nullableInteger, currency_code: string, discrepancy: { type: "boolean" },
              matched_identifiers: { type: "array", items: string },
            }) }, next_cursor: nullableString,
          }) : detail } },
        },
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        ...(list ? { "400": { description: "Invalid SEP attempt filters." } } :
          { "404": createSchemaResponse("SEP attempt not found.", "#/components/schemas/ErrorResponse") }),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/admin/sep-attempts/{id}/creation-evidence" && (method === "get" || method === "post")) {
    const evidenceReference = { type: "string", pattern: "^[A-Za-z0-9_-]{1,128}$" }
    const reason = { type: "string", minLength: 1, maxLength: 500 }
    const entry = {
      type: "object", required: ["actor_id", "at", "reason", "evidence_reference", "outcome"],
      properties: {
        actor_id: { type: "string" }, at: { type: "string", format: "date-time" }, reason,
        evidence_reference: evidenceReference, outcome: { type: "string", enum: ["held"] },
      },
    }
    const properties = {
      attempt_id: { type: "string" }, cart_id: { type: "string" }, amount: { type: "integer" },
      currency_code: { type: "string", enum: ["irr"] }, request_started_at: { type: "string", format: "date-time" },
      expected_terminal: { type: "string", nullable: true }, reason: { type: "string", enum: ["unknown_link_creation"] },
      evidence_references: { type: "array", items: entry },
    }
    return {
      summary: method === "get" ? "Inspect a held SEP link creation" : "Record a SEP creation evidence reference",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      ...(method === "post" ? {
        requestBody: createJsonRequestBody({
          type: "object", additionalProperties: false, required: ["reason", "evidence_reference"],
          properties: { reason, evidence_reference: evidenceReference },
        }),
      } : {}),
      responses: {
        ...(method === "get" ? {
          "200": {
            description: "Held attempt and evidence references.",
            content: { "application/json": { schema: { type: "object", required: Object.keys(properties), properties } } },
          },
        } : {
          "204": { description: "Evidence reference recorded. Reservation stays held." },
          "400": createSchemaResponse("Invalid evidence reference.", "#/components/schemas/ErrorResponse"),
        }),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("SEP evidence permission required.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Attempt was not found.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse("Attempt is outside unknown link creation review.", "#/components/schemas/ErrorResponse"),
      },
    }
  }

  if (apiPath === "/admin/sep-attempts/{id}/settlement-reconciliation" && (method === "get" || method === "post")) {
    const input = {
      action: { type: "string", enum: ["reconcile_unapplied_payment", "reconcile_incomplete_capture"] },
      reason: { type: "string", minLength: 1, maxLength: 500 },
    }
    const check = {
      actor_id: { type: "string" }, at: { type: "string", format: "date-time" },
      ...input, outcome: { type: "string", enum: ["matched", "held"] },
      references: { type: "object", additionalProperties: { type: "string" } },
    }
    return {
      summary: method === "get" ? "Read SEP settlement reconciliation history" : "Reconcile a held SEP settlement",
      description: "Checks persisted evidence only. Replaying the same operator, reason, action, outcome and references reuses the audit entry. Financial records, reservation and shipment state do not change.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      ...(method === "post" ? {
        requestBody: createJsonRequestBody({
          type: "object", additionalProperties: false, required: Object.keys(input), properties: input,
        }),
      } : {}),
      responses: {
        ...(method === "get" ? {
          "200": {
            description: "Attempt and its reconciliation audit history.",
            content: { "application/json": { schema: {
              type: "object", required: ["attempt_id", "checks"],
              properties: {
                attempt_id: { type: "string" },
                checks: { type: "array", items: { type: "object", required: Object.keys(check), properties: check } },
              },
            } } },
          },
        } : {
          "204": { description: "Matching evidence recorded." },
          "400": createSchemaResponse("Invalid reconciliation action.", "#/components/schemas/ErrorResponse"),
          "409": createSchemaResponse("Settlement remains held. Matching evidence is required.", "#/components/schemas/ErrorResponse"),
        }),
        "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("SEP evidence permission required.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("SEP attempt was not found.", "#/components/schemas/ErrorResponse"),
      },
    }
  }

  if (apiPath === "/admin/orders/{id}/sep-shipment" && (method === "get" || method === "post")) {
    const stringOrNull = { type: "string", nullable: true }
    const dateOrNull = { ...stringOrNull, format: "date-time" }
    const actions = {
      type: "object", required: ["annotate_terminal", "retry_inquiry", "approve_shipment"],
      properties: { annotate_terminal: { type: "boolean" }, retry_inquiry: { type: "boolean" }, approve_shipment: { type: "boolean" } },
    }
    const auditProperties = {
      actor_id: { type: "string" }, at: { type: "string", format: "date-time" }, reason: { type: "string" },
    }
    const properties = {
      sep: { type: "boolean", description: "Whether the order uses the SEP shipment policy." },
      eligible: { type: "boolean" },
      reason: { ...stringOrNull, enum: ["follow_up_not_due", "inquiry_pending", "inquiry_unavailable", "inquiry_insufficient", "review", "missing_evidence", "settlement", "canceled", "no_dispatchable_items", null] },
      hold_message: stringOrNull,
      schedule: { ...stringOrNull, enum: ["legacy_24h", "two_check_30_60", null] },
      payment_outcome: { ...stringOrNull, enum: ["paid", "unpaid", null] },
      follow_up_due_at: dateOrNull,
      next_check_at: dateOrNull,
      follow_up_cycle: { type: "integer", nullable: true },
      follow_up_checkpoints: {
        type: "array",
        nullable: true,
        items: {
          type: "object",
          required: ["cycle", "index", "id", "due_at", "dispatched_at", "completed_at", "outcome", "result", "call_id"],
          properties: {
            cycle: { type: "integer" },
            index: { type: "integer", enum: [1, 2] },
            id: { type: "string" },
            due_at: { type: "string", format: "date-time" },
            dispatched_at: dateOrNull,
            completed_at: dateOrNull,
            outcome: { ...stringOrNull, enum: ["success", "failed", null] },
            result: stringOrNull,
            call_id: stringOrNull,
          },
        },
      },
      latest_inquiry: {
        type: "object", nullable: true, required: ["observed_at", "state", "http_status", "outcome"],
        properties: {
          observed_at: dateOrNull, state: { type: "integer", nullable: true },
          http_status: { type: "integer", nullable: true }, outcome: stringOrNull,
        },
      },
      attempt_id: stringOrNull,
      operator_evidence: {
        type: "object", nullable: true,
        properties: {
          terminal_annotation: {
            type: "object", required: [...Object.keys(auditProperties), "terminal_code"],
            properties: { ...auditProperties, terminal_code: { type: "string" } },
          },
          settlement_checks: {
            type: "array",
            items: {
              type: "object", required: [...Object.keys(auditProperties), "outcome", "references"],
              properties: {
                ...auditProperties, outcome: { type: "string", enum: ["held", "matched"] },
                references: { type: "object", additionalProperties: { type: "string" } },
              },
            },
          },
          inquiry_retries: {
            type: "array",
            items: {
              type: "object", required: ["actor_id", "reason", "queued_at", "run_at"],
              properties: {
                actor_id: { type: "string" }, reason: { type: "string" },
                queued_at: { type: "string", format: "date-time" }, run_at: { type: "string", format: "date-time" },
              },
            },
          },
        },
      },
      basis: { ...stringOrNull, enum: ["inquiry", "manual_approval", null] },
      manual_shipment_approval: { type: "object", nullable: true },
      financial_review: { type: "object", nullable: true },
      approval_payment: {
        type: "object", nullable: true, required: ["trx", "amount", "terminal_code"],
        properties: { trx: { type: "string" }, amount: { type: "integer" }, terminal_code: stringOrNull },
      },
      actions,
    }
    const errors = {
      "401": createSchemaResponse("Admin authentication required.", "#/components/schemas/ErrorResponse"),
      "404": createSchemaResponse("Order was not found.", "#/components/schemas/ErrorResponse"),
    }
    const reason = { type: "string", minLength: 1, maxLength: 500 }
    return {
      summary: method === "get" ? "Read order shipment permission" : "Record a SEP reconciliation action",
      description: method === "get" ? "Derived permission, hold reason, schedule, and sanitized evidence. Operator evidence and actions require an allowlisted Admin user." :
        "An allowlisted Admin user may annotate a missing gateway terminal, reconcile a cancellation using persisted evidence, or (for legacy 24-hour SEP orders only) retry a due inquiry or approve shipment after three qualifying failures.",
      security: [{ adminBearerAuth: [] }, { adminSession: [] }],
      ...(method === "post" ? {
        requestBody: createJsonRequestBody({ oneOf: [
          {
            type: "object", additionalProperties: false,
            required: ["action", "reason", "evidence_reference", "trx", "amount", "terminal_code"],
            properties: {
              action: { type: "string", enum: ["approve_shipment"] }, reason,
              evidence_reference: { type: "string", minLength: 1, maxLength: 250 },
              trx: { type: "string", maxLength: 128 }, amount: { type: "integer", minimum: 1 },
              terminal_code: { ...stringOrNull, pattern: "^[0-9]{1,32}$" },
            },
          },
          {
            type: "object", additionalProperties: false, required: ["action", "reason", "terminal_code"],
            properties: { action: { type: "string", enum: ["annotate_terminal"] }, reason, terminal_code: { type: "string", pattern: "^[0-9]{1,32}$" } },
          },
          {
            type: "object", additionalProperties: false, required: ["action", "reason"],
            properties: { action: { type: "string", enum: ["retry_inquiry", "reconcile_settlement"] }, reason },
          },
        ] }),
        responses: {
          ...errors,
          "204": { description: "Action accepted. An identical annotation replay has the same result." },
          "400": { description: "Invalid action or unavailable SEP attempt." },
          "403": { description: "SEP evidence permission required." },
          "409": { description: "Conflicting annotation, inquiry outside the allowed window, or insufficient settlement evidence." },
        },
      } : {
        responses: {
          ...errors,
          "200": {
            description: "Current shipment permission.",
            content: { "application/json": { schema: { type: "object", required: Object.keys(properties), properties } } },
          },
        },
      }),
    }
  }

  if (apiPath === "/payment/gateways/sep/callback" && method === "get") {
    return {
      tags: ["Payment", "Payment (custom)"],
      summary: "Signal reconciliation for a known SEP transaction",
      security: [],
      parameters: [{ name: "trx", in: "query", required: true, schema: { type: "string", pattern: "^[A-Za-z0-9_+=-]{1,128}$" } }],
      responses: {
        "302": { description: "Redirect to the configured payment result with the opaque result handle." },
        "400": createSchemaResponse("Malformed transaction identifier.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Unknown transaction or SEP unavailable.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/carts/{id}/refresh-pricing" && method === "post") {
    return {
      tags: ["Cart", "Store API (custom)"],
      summary: "Reprice an open cart from authoritative catalog prices",
      description:
        "Refreshes an open cart under the cart admission lock using Medusa refreshCartItemsWorkflow with force_refresh: true, preserving custom-priced lines while re-evaluating contextual prices, promotions, taxes, and shipping. Guest carts, including carts linked to a guest customer record, require a matching publishable key sales channel. Carts owned by a registered customer require the owning customer session or bearer token. Completed carts and carts with an active payment attempt return 409.",
      security: [{ publishableApiKey: [] }, { customerBearerAuth: [], publishableApiKey: [] }, { customerSession: [], publishableApiKey: [] }],
      parameters: [
        {
          name: "fields",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Optional Medusa cart field projection.",
        },
      ],
      requestBody: createJsonRequestBody({
        type: "object",
        additionalProperties: false,
        properties: {},
      }),
      responses: {
        "200": createSchemaResponse("Refreshed cart and authoritative quote revision.", "#/components/schemas/RefreshCartPricingResponse"),
        "400": createSchemaResponse("Unavailable variant price or invalid cart state.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Authentication is required for carts owned by registered customers (code='cart_owner_auth_required').", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("Cart belongs to a different customer.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Cart not found.", "#/components/schemas/ErrorResponse"),
        "409": createSchemaResponse("Cart is already completed or has an active checkout attempt.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/payment-collections/{id}/payment-sessions" && method === "post") {
    return {
      tags: ["Payment"],
      summary: "Create a payment session for a cart payment collection",
      description:
        "Creates a payment session on a cart payment collection under the cart admission guard. Rejects direct SEP creation (use /store/carts/{cart_id}/sep-payment). When legacy Jibimo (pp_jibimo_jibimo) is enabled, requires data.quote_revision, reprices the cart under the lock, and returns 409 CartQuoteConflictResponse if any line price or payable total changed.",
      security: [{ publishableApiKey: [] }, { customerBearerAuth: [], publishableApiKey: [] }, { customerSession: [], publishableApiKey: [] }],
      requestBody: createJsonRequestBody({
        type: "object",
        additionalProperties: false,
        required: ["provider_id"],
        properties: {
          provider_id: { type: "string" },
          data: {
            type: "object",
            additionalProperties: true,
            properties: {
              cart_id: { type: "string" },
              quote_revision: {
                type: "string",
                description: "Reviewed cart quote revision required when provider_id is pp_jibimo_jibimo.",
              },
            },
          },
        },
      }),
      responses: {
        "200": {
          description: "Payment collection with created payment session.",
        },
        "400": createSchemaResponse("Validation error, missing quote_revision, or unavailable price.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Authentication is required for customer-owned carts.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("Cart ownership mismatch or direct SEP payment session creation denied.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Payment collection or cart not found.", "#/components/schemas/ErrorResponse"),
        "409": {
          description: "Quote changed (returns refreshed cart and quote_revision), active checkout in progress, or cart already completed.",
          content: {
            "application/json": {
              schema: {
                oneOf: [
                  { $ref: "#/components/schemas/CartQuoteConflictResponse" },
                  {
                    allOf: [
                      { $ref: "#/components/schemas/ErrorResponse" },
                      {
                        not: {
                          type: "object",
                          required: ["code"],
                          properties: {
                            code: { type: "string", enum: ["cart_price_changed"] },
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/payment-providers" && method === "get") {
    return {
      tags: ["Payment", "Store API (custom)"],
      summary: "List regional payment providers for checkout",
      description:
        "Returns enabled payment providers for the given region_id, excluding disabled or paused providers. When pp_sep_sep is returned, includes its inclusive Rial (irr) charge limits in min_amount and max_amount.",
      security: [{ publishableApiKey: [] }],
      parameters: [
        {
          name: "region_id",
          in: "query",
          required: true,
          schema: { type: "string" },
          description: "Medusa region ID to list available checkout payment providers for.",
        },
        {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 1 },
        },
        {
          name: "offset",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 0 },
        },
        {
          name: "fields",
          in: "query",
          required: false,
          schema: { type: "string" },
        },
      ],
      responses: {
        "200": createSchemaResponse(
          "Regional payment providers available for checkout.",
          "#/components/schemas/StorePaymentProviderListResponse",
        ),
        "400": createSchemaResponse("Invalid query parameters.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Publishable API key is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("region_id query parameter is required.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Resource not found.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/carts/{cart_id}/sep-payment" && method === "post") {
    return {
      tags: ["Payment", "Store API (custom)"],
      summary: "Start or resume a SEP payment",
      description:
        "Starts a new SEP payment or resumes an active/completed attempt. New submissions require quote_revision, reprice the cart under the admission lock, return 409 CartQuoteConflictResponse with the refreshed cart when line prices or payable totals changed, and validate the authoritative repriced integer Rial total against the inclusive configured SEP bounds (default 10,000 to 1,000,000,000 Rial, returning 400 with code='sep_amount_out_of_range' before creating a reservation, payment session, or gateway request). Active attempts and completed carts return their persisted state using stored evidence without repricing.",
      security: [{ customerBearerAuth: [] }, { customerSession: [] }],
      parameters: [
        {
          name: "fields",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Optional Medusa cart field projection used in 409 CartQuoteConflictResponse.",
        },
      ],
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/StartSepPaymentInput",
      }),
      responses: {
        "200": {
          description: "SEP initiation state or the persisted outcome of a completed checkout.",
          content: { "application/json": { schema: {
            type: "object",
            required: ["status", "result_id", "payment_url"],
            properties: {
              status: { type: "string", enum: ["ready", "pending", "completed"] },
              result_id: { type: "string", nullable: true },
              payment_url: { type: "string", nullable: true },
              checkout_outcome: { $ref: "#/components/schemas/CompletedCheckoutOutcome" },
            },
          } } },
        },
        "400": createSchemaResponse("The cart is not payable, quote_revision is missing, a variant price is unavailable, or the repriced cart total is outside the allowed SEP Rial bounds (code='sep_amount_out_of_range').", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Customer authentication is required.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("The cart was not found or SEP is unavailable.", "#/components/schemas/ErrorResponse"),
        "409": {
          description: "Quote changed (returns refreshed cart and quote_revision), or the checkout is in progress or under review.",
          content: {
            "application/json": {
              schema: {
                oneOf: [
                  { $ref: "#/components/schemas/CartQuoteConflictResponse" },
                  { $ref: "#/components/schemas/SepPaymentAttemptBlockedResponse" },
                  {
                    allOf: [
                      { $ref: "#/components/schemas/ErrorResponse" },
                      {
                        not: {
                          type: "object",
                          required: ["code"],
                          properties: {
                            code: { type: "string", enum: ["cart_price_changed", "SEP_PAYMENT_ATTEMPT_BLOCKED"] },
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
        "502": createSchemaResponse(
          "Gateway link issuance failed before a usable transaction ID and payable URL were persisted.",
          "#/components/schemas/SepPaymentIssuanceFailedResponse",
        ),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/payment/results/{result_id}" && method === "get") {
    return {
      tags: ["Payment", "Store API (custom)"],
      summary: "Retrieve a safe payment result",
      description:
        "Returns a sanitized payment result. SEP results require the authenticated owner. Unknown, anonymous SEP, and non-owner SEP requests return 404.",
      responses: {
        "200": createSchemaResponse("Safe payment result response.", "#/components/schemas/PaymentResultResponse"),
        "404": createSchemaResponse("Payment result was not found.", "#/components/schemas/PaymentResultResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/locations/provinces" && method === "get") {
    return {
      tags: ["Location", "Store API (custom)"],
      summary: "List active provinces",
      description: "Returns active Iran provinces for Store API province dropdowns. Medusa address records are not modified or related to these location records.",
      responses: {
        "200": createSchemaResponse("Active provinces response.", "#/components/schemas/LocationProvincesResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/LocationErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/locations/provinces/{province_code}/cities" && method === "get") {
    return {
      tags: ["Location", "Store API (custom)"],
      summary: "List active cities for a province",
      description: "Returns active cities for an active province code. Invalid or inactive province codes return a project-standard location validation error.",
      responses: {
        "200": createSchemaResponse("Active cities response.", "#/components/schemas/LocationCitiesResponse"),
        "400": createSchemaResponse("Invalid or inactive province.", "#/components/schemas/LocationErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/LocationErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/locations/validate" && method === "get") {
    return {
      tags: ["Location", "Store API (custom)"],
      summary: "Validate a province and city pair",
      description:
        "Validates that province_code and city_code are active and that the city belongs to the province. Frontends can use the returned Persian names as normal Medusa address province/city field values.",
      parameters: [
        {
          name: "province_code",
          in: "query",
          required: true,
          schema: { type: "string" },
        },
        {
          name: "city_code",
          in: "query",
          required: true,
          schema: { type: "string" },
        },
      ],
      responses: {
        "200": createSchemaResponse("Valid location pair.", "#/components/schemas/LocationValidationResponse"),
        "400": createSchemaResponse("Invalid, inactive, or mismatched province/city pair.", "#/components/schemas/LocationErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/LocationErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/customers/me/wallet/transactions" && method === "get") {
    return {
      tags: ["Store Credit", "Store API (custom)"],
      summary: "List authenticated customer wallet transactions",
      description:
        "Customer-authenticated, paginated wallet history. The backend resolves the current customer from authentication, finds only that customer's store-credit accounts, and returns their persistent loyalty-plugin account transactions ordered newest first (created_at DESC, id DESC) before pagination. Amounts are integer Rial values.",
      security: [{ customerBearerAuth: [] }, { customerSession: [] }],
      parameters: [
        {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          description: "Maximum number of transactions to return.",
        },
        {
          name: "offset",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 0, default: 0 },
          description: "Number of newest transactions to skip.",
        },
      ],
      responses: {
        "200": createSchemaResponse("Wallet transaction history.", "#/components/schemas/WalletTransactionsResponse"),
        "401": createSchemaResponse("Authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/customers/me/wallet" && method === "get") {
    return {
      tags: ["Store Credit", "Store API (custom)"],
      summary: "Get the authenticated customer wallet",
      description:
        "Returns normalized wallet/store-credit data for the authenticated customer. Balances are read from @medusajs/loyalty-plugin store-credit accounts and no frontend-provided account or customer identifiers are trusted.",
      responses: {
        "200": createSchemaResponse("Normalized wallet response.", "#/components/schemas/WalletResponse"),
        "401": createSchemaResponse("Authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/carts/{cart_id}/complete-with-store-credit" && method === "post") {
    return {
      tags: ["Store Credit", "Cart", "Store API (custom)"],
      summary: "Complete a cart fully with wallet/store credit",
      description:
        "Customer-authenticated full-wallet checkout endpoint. For new submissions, it requires quote_revision, reprices the cart under the admission lock, and returns 409 CartQuoteConflictResponse if line prices or payable totals changed before locking the wallet or creating debits. It validates cart ownership and checkout readiness, removes stale store-credit lines, applies exactly enough @medusajs/loyalty-plugin store credit, verifies the remaining payable total is zero, and completes the cart through Medusa completeCartWorkflow. Completed carts with an existing order are returned idempotently without repricing.",
      parameters: [
        {
          name: "fields",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Optional Medusa cart field projection used in 409 CartQuoteConflictResponse.",
        },
      ],
      requestBody: createJsonRequestBody({
        $ref: "#/components/schemas/CompleteCartWithStoreCreditInput",
      }),
      responses: {
        "200": createSchemaResponse("Returns the persisted checkout outcome without attempting another payment.", "#/components/schemas/CompleteCartWithStoreCreditResponse"),
        "201": createSchemaResponse("Wallet credit covered the full cart total and a Medusa order was created.", "#/components/schemas/CompleteCartWithStoreCreditResponse"),
        "400": createSchemaResponse(
          "Completed cart without order, empty cart, missing address/shipping info, missing quote_revision, unavailable price, insufficient wallet balance, currency mismatch, wallet apply failure, or completion failure.",
          "#/components/schemas/ErrorResponse",
        ),
        "401": createSchemaResponse("Authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("Cart ownership mismatch.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Cart not found.", "#/components/schemas/ErrorResponse"),
        "409": {
          description: "Quote changed (returns refreshed cart and quote_revision) or active checkout in progress.",
          content: {
            "application/json": {
              schema: {
                oneOf: [
                  { $ref: "#/components/schemas/CartQuoteConflictResponse" },
                  {
                    allOf: [
                      { $ref: "#/components/schemas/ErrorResponse" },
                      {
                        not: {
                          type: "object",
                          required: ["code"],
                          properties: {
                            code: { type: "string", enum: ["cart_price_changed"] },
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath.includes("store-credit-accounts") || apiPath === "/store/carts/{id}/store-credits") {
    const isStore = apiPath.startsWith("/store")
    const responseSchema = apiPath.endsWith("/transactions")
      ? "#/components/schemas/LoyaltyStoreCreditTransactionsResponse"
      : apiPath.endsWith("/store-credit-accounts") && method === "get"
        ? "#/components/schemas/LoyaltyStoreCreditAccountsResponse"
        : apiPath === "/store/carts/{id}/store-credits"
          ? "#/components/schemas/LoyaltyCartResponse"
          : "#/components/schemas/LoyaltyStoreCreditAccountResponse"
    const requestSchema =
      apiPath === "/admin/store-credit-accounts" && method === "post"
        ? "#/components/schemas/LoyaltyCreateStoreCreditAccountInput"
        : apiPath === "/admin/store-credit-accounts/{id}/credit" && method === "post"
          ? "#/components/schemas/LoyaltyCreditStoreCreditAccountInput"
          : apiPath === "/store/store-credit-accounts/claim" && method === "post"
            ? "#/components/schemas/LoyaltyClaimStoreCreditAccountInput"
            : apiPath === "/store/carts/{id}/store-credits" && method === "post"
              ? "#/components/schemas/LoyaltyAddStoreCreditsToCartInput"
              : undefined

    return {
      tags: ["Store Credit", isStore && apiPath.startsWith("/store/carts") ? "Cart" : isStore ? "Store API" : "Admin API"],
      summary: `${method.toUpperCase()} ${apiPath}`,
      description: "@medusajs/loyalty-plugin route discovered from the installed package. This documents the real plugin path and intentionally does not add synthetic wallet endpoints.",
      ...(requestSchema ? { requestBody: createJsonRequestBody({ $ref: requestSchema }) } : {}),
      responses: {
        "200": createSchemaResponse("Successful loyalty store-credit response.", responseSchema),
        "400": createSchemaResponse("Validation error.", "#/components/schemas/ErrorResponse"),
        "401": createSchemaResponse("Authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("The authenticated principal is not allowed to access this resource.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Resource not found.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (["/store/custom", "/admin/custom"].includes(apiPath) && method === "get") {
    return {
      summary: `${method.toUpperCase()} ${apiPath}`,
      description: "Project-specific health-style route that returns HTTP 200 with no response body.",
      responses: {
        "200": { description: "OK. No response body." },
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  if (apiPath === "/store/products" && method === "get") {
    const stringOrStringArray = {
      oneOf: [
        { type: "string" },
        { type: "array", items: { type: "string" } },
      ],
    }

    return {
      tags: ["Product"],
      summary: "List published store products",
      description: [
        "Lists published products visible in the active sales channel(s), applying all category, tag, search, and product filters before sorting and pagination.",
        "Defaults to newest first (created_at DESC, id ASC) when order is omitted or set to -created_at.",
        "Supports order=price_asc and order=price_desc using the lowest effective regional price (integer Rial, irr) among purchasable variants (unmanaged inventory, allow_backorder, or inventory_quantity > 0 with a positive regional price); products without a priced purchasable variant are placed last in both price directions.",
        "Equal timestamps and equal effective prices break ties deterministically by product ID ascending.",
      ].join(" "),
      security: [{ publishableApiKey: [] }],
      parameters: [
        {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 0, default: 50 },
          description: "Maximum number of products to return.",
        },
        {
          name: "offset",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 0, default: 0 },
          description: "Number of products to skip before selecting the page.",
        },
        {
          name: "order",
          in: "query",
          required: false,
          schema: {
            type: "string",
            default: "-created_at",
          },
          description:
            "Sort across the full filtered result before pagination. Use a supported product field such as id for ascending order or prefix it with - for descending order (for example, -id). Defaults to -created_at. Use price_asc or price_desc with regional pricing context to sort by the lowest purchasable regional price.",
        },
        {
          name: "region_id",
          in: "query",
          required: false,
          schema: { type: "string" },
          description:
            "Region identifier used to compute variant calculated_price values (integer Rial, irr). Required when order is price_asc or price_desc unless pricing context is derived from country_code or cart_id.",
        },
        {
          name: "country_code",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "ISO-2 country code used for regional pricing and tax context.",
        },
        {
          name: "province",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Province code used for regional tax context.",
        },
        {
          name: "cart_id",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Optional cart ID used to derive pricing/tax context.",
        },
        {
          name: "category_id",
          in: "query",
          required: false,
          schema: stringOrStringArray,
          description: "Filter by one or more active, non-internal product category IDs.",
        },
        {
          name: "fields",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Comma-separated Medusa fields/relations selection (for example *variants.calculated_price,+variants.inventory_quantity).",
        },
        {
          name: "q",
          in: "query",
          required: false,
          schema: { type: "string" },
          description: "Search query string.",
        },
        {
          name: "handle",
          in: "query",
          required: false,
          schema: stringOrStringArray,
          description: "Filter by one or more product handles.",
        },
        {
          name: "id",
          in: "query",
          required: false,
          schema: stringOrStringArray,
          description: "Filter by one or more product IDs.",
        },
        {
          name: "sales_channel_id",
          in: "query",
          required: false,
          schema: stringOrStringArray,
          description: "Filter by sales channel ID(s) allowed by the publishable API key.",
        },
      ],
      responses: {
        "200": {
          description: "Paginated published products matching the filters in global sort order.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["products", "count", "offset", "limit"],
                properties: {
                  products: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["id", "title", "handle"],
                      additionalProperties: true,
                      properties: {
                        id: { type: "string" },
                        title: { type: "string" },
                        handle: { type: "string" },
                        created_at: { type: "string", format: "date-time" },
                        updated_at: { type: "string", format: "date-time" },
                        variants: {
                          type: "array",
                          items: {
                            type: "object",
                            additionalProperties: true,
                          },
                        },
                      },
                    },
                  },
                  count: { type: "integer" },
                  offset: { type: "integer" },
                  limit: { type: "integer" },
                },
              },
            },
          },
        },
        "400": createSchemaResponse(
          "Validation error or missing regional pricing context for price sorting.",
          "#/components/schemas/ErrorResponse",
        ),
        "401": createSchemaResponse("Authentication is missing or invalid.", "#/components/schemas/ErrorResponse"),
        "403": createSchemaResponse("The authenticated principal is not allowed to access this resource.", "#/components/schemas/ErrorResponse"),
        "404": createSchemaResponse("Resource not found.", "#/components/schemas/ErrorResponse"),
        default: createSchemaResponse("Unexpected error response.", "#/components/schemas/ErrorResponse"),
      },
    } satisfies Partial<OpenApiOperation>
  }

  return undefined
}

const createOperation = ({
  apiPath,
  method,
  source,
  custom,
  middleware,
}: {
  apiPath: string
  method: HttpMethod
  source: string
  custom: boolean
  middleware?: MiddlewareMetadata
}): OpenApiOperation => {
  const manualOperation = getManualOperation(apiPath, method)
  const pathParameters = getPathParameters(apiPath)
  const parameters: unknown[] = [...pathParameters, ...(manualOperation?.parameters ?? [])]
  const schemaNotes = [...(middleware?.schemaNotes ?? [])]

  if (middleware?.querySchema) {
    parameters.push(...getQueryParameters(middleware.querySchema))
  }

  const requestBody = manualOperation?.requestBody ?? (middleware?.bodySchema ? createJsonRequestBody(middleware.bodySchema) : undefined)
  const security = manualOperation?.security ?? getSecurity(apiPath, middleware)

  return {
    tags: manualOperation?.tags ?? [getTag(apiPath, custom)],
    summary: manualOperation?.summary ?? `${method.toUpperCase()} ${apiPath}`,
    description:
      manualOperation?.description ??
      [
        `${source} route discovered from installed application files.`,
        middleware?.bodySchema || middleware?.querySchema
          ? "Available request body and/or query schemas were generated from Medusa zod validators registered in route middleware."
          : "No route-level request validators were found for this operation, so request schemas are intentionally omitted rather than guessed.",
        "Response schemas are documented only for project-specific routes whose response shape is clear and stable.",
      ].join(" "),
    ...(parameters.length ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    ...(security ? { security } : {}),
    responses: manualOperation?.responses ?? createDefaultResponses(apiPath, method),
    ...(schemaNotes.length ? { "x-schemaNotes": schemaNotes } : {}),
  }
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const routeMatchesMiddleware = (apiPath: string, method: HttpMethod, middleware: MiddlewareMetadata) => {
  const normalizedMatcher = toOpenApiPath(middleware.matcher)
  const matcherPattern = normalizedMatcher
    .split("/")
    .map((segment) => {
      if (!segment) {
        return ""
      }

      if (segment.startsWith("{") && segment.endsWith("}")) {
        return "[^/]+"
      }

      return escapeRegex(segment)
    })
    .join("/")
  const matcherRegex = new RegExp(`^${matcherPattern}/?$`)

  const methodMatches = middleware.methods.includes("ALL") || middleware.methods.includes(method.toUpperCase())
  const wildcardMatches = middleware.matcher.endsWith("*") && apiPath.startsWith(normalizedMatcher)

  return methodMatches && (normalizedMatcher === apiPath || wildcardMatches || matcherRegex.test(apiPath))
}

const getMiddlewareForRoute = (apiPath: string, method: HttpMethod, middlewareMetadata: MiddlewareMetadata[]) => {
  return middlewareMetadata.find((middleware) => routeMatchesMiddleware(apiPath, method, middleware))
}

const collectMedusaMiddlewareMetadata = () => {
  const routeRoots = JSON.stringify(getRouteRoots().map(({ root }) => root))
  const script = String.raw`
const fs = require("node:fs")
const path = require("node:path")

const root = path.dirname(path.dirname(require.resolve("@medusajs/framework")))
const zod = require("zod")
const validateBodyModule = require(path.join(root, "dist/http/utils/validate-body.js"))
const validateQueryModule = require(path.join(root, "dist/http/utils/validate-query.js"))
const frameworkModule = require("@medusajs/framework")
const frameworkHttpAuthModule = require(path.join(root, "dist/http/middlewares/authenticate-middleware.js"))
const utilsAuthModule = require(path.join(path.dirname(require.resolve("@medusajs/medusa/package.json")), "dist/utils/middlewares/authenticate-middleware.js"))

const sanitizeJsonSchema = (schema) => {
  if (Array.isArray(schema)) {
    return schema.map(sanitizeJsonSchema)
  }

  if (!schema || typeof schema !== "object") {
    return schema
  }

  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => key !== "$schema")
      .map(([key, value]) => [key, sanitizeJsonSchema(value)]),
  )
}

const toJsonSchema = (schema) => {
  try {
    return { schema: sanitizeJsonSchema(zod.toJSONSchema(schema, { io: "input" })) }
  } catch (error) {
    return { note: error instanceof Error ? error.message : "Unable to convert zod schema to JSON Schema" }
  }
}

const captureValidateBody = (schema) => {
  const fn = () => undefined
  const converted = toJsonSchema(schema)
  fn.__openapi = { type: "body", ...converted }
  return fn
}

const captureValidateQuery = (schema) => {
  const fn = () => undefined
  const converted = toJsonSchema(schema)
  fn.__openapi = { type: "query", ...converted }
  return fn
}

const captureAuthenticate = (actor, methods, options) => {
  const fn = () => undefined
  fn.__openapi = { type: "auth", actor, methods: Array.isArray(methods) ? methods : [methods], options }
  return fn
}

validateBodyModule.validateAndTransformBody = captureValidateBody
validateQueryModule.validateAndTransformQuery = captureValidateQuery
frameworkModule.validateAndTransformBody = captureValidateBody
frameworkModule.validateAndTransformQuery = captureValidateQuery
frameworkModule.authenticate = captureAuthenticate
frameworkHttpAuthModule.authenticate = captureAuthenticate
utilsAuthModule.authenticate = captureAuthenticate

const routeRoots = ROUTE_ROOTS_PLACEHOLDER
const files = []
const walk = (directory) => {
  if (!fs.existsSync(directory)) {
    return
  }
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      walk(fullPath)
    } else if (entry.name === "middlewares.js") {
      files.push(fullPath)
    }
  }
}
for (const routeRoot of routeRoots) {
  walk(routeRoot)
}

const metadata = []
for (const file of files) {
  let exported
  try {
    exported = require(file)
  } catch (error) {
    continue
  }

  for (const value of Object.values(exported)) {
    if (!Array.isArray(value)) {
      continue
    }

    for (const route of value) {
      if (!route || !route.matcher || !route.middlewares) {
        continue
      }

      const methods = Array.isArray(route.method) ? route.method : [route.method || "ALL"]
      const item = { matcher: route.matcher, methods, schemaNotes: [] }

      for (const middleware of route.middlewares) {
        const openapi = middleware && middleware.__openapi
        if (!openapi) {
          continue
        }

        if (openapi.type === "body") {
          if (openapi.schema) item.bodySchema = openapi.schema
          if (openapi.note) item.schemaNotes.push("Body schema conversion skipped: " + openapi.note)
        }

        if (openapi.type === "query") {
          if (openapi.schema) item.querySchema = openapi.schema
          if (openapi.note) item.schemaNotes.push("Query schema conversion skipped: " + openapi.note)
        }

        if (openapi.type === "auth") {
          item.auth ||= []
          item.auth.push({ actor: openapi.actor, methods: openapi.methods, options: openapi.options })
        }
      }

      metadata.push(item)
    }
  }
}

process.stdout.write(JSON.stringify(metadata))
`

  try {
    return JSON.parse(
      execFileSync(process.execPath, ["-e", script], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          MEDUSA_TELEMETRY_DISABLED: "true",
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 30_000,
      }),
    ) as MiddlewareMetadata[]
  } catch {
    return []
  }
}

const createComponents = (): OpenApiDocument["components"] => ({
  schemas: {
    WalletTopUpInitiateInput: {
      type: "object",
      additionalProperties: false,
      properties: {
        amount: {
          type: "integer",
          minimum: 1,
          example: 1000000,
          description: "Top-up amount in Rial. Frontends may accept Toman, but must convert and send Rial to the backend.",
        },
        method: {
          type: "string",
          enum: ["sep", "mock"],
          description: "Wallet top-up method. Omit only for legacy development/test mock compatibility.",
        },
        idempotency_key: {
          type: "string",
          minLength: 8,
          maxLength: 128,
          description: "Customer-scoped idempotency key required when method is 'sep'.",
        },
      },
      required: ["amount"],
    },
    WalletTopUpStatus: {
      type: "string",
      enum: ["pending", "processing", "succeeded", "failed", "cancelled"],
    },
    WalletTopUp: {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { type: "string", example: "wtu_123" },
        customer_id: { type: "string", example: "cus_123" },
        amount: {
          type: "number",
          example: 1000000,
          description: "Top-up amount in Rial.",
        },
        currency_code: { type: "string", enum: ["irr"] },
        gateway: { type: "string", enum: ["sep", "jibimo"] },
        status: { $ref: "#/components/schemas/WalletTopUpStatus" },
        payment_reference: {
          type: "string",
          example: "wtu_1780000000000_abcd1234",
        },
        gateway_transaction_id: {
          type: "string",
          nullable: true,
          example: "sepfx_123",
        },
        bank_tracking_code: {
          type: "string",
          nullable: true,
          example: null,
        },
        store_credit_account_id: {
          type: "string",
          nullable: true,
          example: "sc_acc_123",
        },
        store_credit_transaction_id: {
          type: "string",
          nullable: true,
          example: "sc_trx_123",
        },
        failure_reason: {
          type: "string",
          nullable: true,
          example: "payment_failed",
        },
        processed_at: { type: "string", format: "date-time", nullable: true },
        created_at: { type: "string", format: "date-time", nullable: true },
        updated_at: { type: "string", format: "date-time", nullable: true },
      },
    },
    WalletTopUpResponse: {
      type: "object",
      additionalProperties: false,
      properties: { top_up: { $ref: "#/components/schemas/WalletTopUp" } },
      required: ["top_up"],
    },
    WalletTopUpCallbackResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        top_up: { $ref: "#/components/schemas/WalletTopUp" },
        status: { $ref: "#/components/schemas/WalletTopUpStatus" },
      },
      required: ["top_up", "status"],
    },
    WalletTopUpsResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        top_ups: {
          type: "array",
          items: { $ref: "#/components/schemas/WalletTopUp" },
        },
        count: { type: "number" },
        limit: { type: "number" },
        offset: { type: "number" },
      },
      required: ["top_ups", "count", "limit", "offset"],
    },
    WalletTopUpPaymentRedirect: {
      type: "object",
      additionalProperties: true,
      properties: {
        redirect_url: {
          type: "string",
          format: "uri",
          nullable: true,
          example: "http://localhost:9000/payment/gateways/jibimo/mock?trx=mock_jibimo_trx_123",
        },
        trx: { type: "string", nullable: true, example: "mock_jibimo_trx_123" },
      },
      required: ["redirect_url", "trx"],
    },
    WalletTopUpInitiateResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        top_up: { $ref: "#/components/schemas/WalletTopUp" },
        payment: { $ref: "#/components/schemas/WalletTopUpPaymentRedirect" },
      },
      required: ["top_up", "payment"],
    },
    WalletJibimoCallbackInput: {
      type: "object",
      additionalProperties: true,
      properties: {
        trx: {
          type: "string",
          pattern: "^mock_jibimo_trx_",
          description: "Mock Jibimo transaction id.",
        },
        transaction_id: {
          type: "string",
          description: "Alias accepted by the implementation for trx.",
        },
        reference: {
          type: "string",
          description: "Wallet top-up payment reference.",
        },
        payment_reference: {
          type: "string",
          description: "Alias accepted by the implementation for reference.",
        },
        mock_status: mockJibimoStatusSchema,
      },
    },
    ErrorResponse: {
      type: "object",
      additionalProperties: true,
      properties: {
        type: { type: "string" },
        message: { type: "string" },
        code: { type: "string" },
      },
      required: ["message"],
    },

    LocationErrorResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        success: { type: "boolean", enum: [false] },
        code: { type: "string" },
        message: { type: "string" },
      },
      required: ["success", "code", "message"],
    },
    LocationProvince: {
      type: "object",
      additionalProperties: false,
      properties: {
        code: { type: "string", example: "tehran" },
        name: { type: "string", example: "تهران" },
      },
      required: ["code", "name"],
    },
    LocationCity: {
      type: "object",
      additionalProperties: false,
      properties: {
        code: { type: "string", example: "tehran" },
        name: { type: "string", example: "تهران" },
        province_code: { type: "string", example: "tehran" },
      },
      required: ["code", "name", "province_code"],
    },
    LocationProvincesResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        provinces: {
          type: "array",
          items: { $ref: "#/components/schemas/LocationProvince" },
        },
      },
      required: ["provinces"],
    },
    LocationCitiesResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        cities: {
          type: "array",
          items: { $ref: "#/components/schemas/LocationCity" },
        },
      },
      required: ["cities"],
    },
    LocationValidationResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        valid: { type: "boolean", enum: [true] },
        province: { $ref: "#/components/schemas/LocationProvince" },
        city: { $ref: "#/components/schemas/LocationCity" },
      },
      required: ["valid", "province", "city"],
    },
    OtpAuthErrorResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        success: { type: "boolean", enum: [false] },
        code: { type: "string" },
        message: { type: "string" },
      },
      required: ["success", "code", "message"],
    },
    RequestOtpInput: zodToJsonSchema(requestOtpSchema),
    VerifyOtpInput: zodToJsonSchema(verifyOtpSchema),
    SuccessResponse: zodToJsonSchema(successResponseSchema),
    OtpCustomer: zodToJsonSchema(otpCustomerSchema),
    VerifyOtpResponse: zodToJsonSchema(verifyOtpResponseSchema),

    CancelOrderToWalletInput: zodToJsonSchema(cancelOrderToWalletInputSchema),
    AdminCancelOrderToWalletInput: {
      type: "object",
      additionalProperties: false,
      properties: {
        reason: {
          type: "string",
          maxLength: 255,
          description: "Cancellation reason (required when initiating a new Admin SEP or wallet-paid cancellation; ignored when resuming or replaying).",
        },
      },
    },
    AdminSepCancelToWalletDestination: {
      type: "object",
      additionalProperties: false,
      properties: {
        settlement_type: { type: "string", enum: ["store_credit"] },
        customer_id: { type: "string", nullable: true },
        customer_email: { type: "string", nullable: true },
        customer_name: { type: "string", nullable: true },
        store_credit_account_id: { type: "string", nullable: true },
        currency_code: { type: "string", enum: ["irr"] },
      },
      required: ["settlement_type", "customer_id", "customer_email", "customer_name", "store_credit_account_id", "currency_code"],
    },
    AdminSepCancelToWalletAuditSummary: {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { type: "string" },
        status: { type: "string" },
        reason: { type: "string", nullable: true },
        initiated_by_actor_type: { type: "string", nullable: true },
        initiated_by_actor_id: { type: "string", nullable: true },
        ledger_reference_id: { type: "string", nullable: true },
      },
      required: ["id", "status", "reason", "initiated_by_actor_type", "initiated_by_actor_id", "ledger_reference_id"],
    },
    AdminSepCancelToWalletEligibilityResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        order_id: { type: "string", example: "order_123" },
        display_id: { type: "integer", nullable: true, example: 101 },
        sep: { type: "boolean" },
        payment_source: {
          type: "string",
          enum: ["store_credit", "jibimo", "sep", "mixed", "unknown"],
        },
        state: {
          type: "string",
          enum: ["eligible", "recoverable", "completed", "requires_review", "unavailable"],
        },
        can_cancel: { type: "boolean" },
        can_resume: { type: "boolean" },
        read_only: { type: "boolean" },
        reason_code: { type: "string", nullable: true },
        reason: { type: "string", nullable: true },
        refund: {
          allOf: [{ $ref: "#/components/schemas/CancelOrderToWalletRefund" }],
          nullable: true,
        },
        destination: {
          allOf: [{ $ref: "#/components/schemas/AdminSepCancelToWalletDestination" }],
          nullable: true,
        },
        store_credit: {
          allOf: [{ $ref: "#/components/schemas/CancelOrderToWalletStoreCredit" }],
          nullable: true,
        },
        audit: {
          allOf: [{ $ref: "#/components/schemas/AdminSepCancelToWalletAuditSummary" }],
          nullable: true,
        },
      },
      required: [
        "order_id",
        "display_id",
        "sep",
        "payment_source",
        "state",
        "can_cancel",
        "can_resume",
        "read_only",
        "reason_code",
        "reason",
        "refund",
        "destination",
        "store_credit",
        "audit",
      ],
    },
    AdminOrderVerifiedWalletRefund: {
      type: "object",
      additionalProperties: false,
      properties: {
        status: { type: "string", enum: ["completed"] },
        settlement_type: { type: "string", enum: ["store_credit"] },
        payment_source: { type: "string", enum: ["sep", "store_credit"] },
        amount: { type: "integer", example: 1200000 },
        currency_code: { type: "string", enum: ["irr"] },
        account_id: { type: "string", example: "sc_acc_123" },
        transaction_id: { type: "string", example: "sc_trx_123" },
        ledger_reference_id: { type: "string", example: "order_cancellation_refund:order_123" },
        refunded_at: { type: "string", format: "date-time", nullable: true },
        initiated_by_actor_type: { type: "string", nullable: true },
        initiated_by_actor_id: { type: "string", nullable: true },
        reason: { type: "string", nullable: true },
      },
      required: [
        "status",
        "settlement_type",
        "payment_source",
        "amount",
        "currency_code",
        "account_id",
        "transaction_id",
        "ledger_reference_id",
        "refunded_at",
        "initiated_by_actor_type",
        "initiated_by_actor_id",
        "reason",
      ],
    },
    AdminOrderWalletRefundResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        order_id: { type: "string", example: "order_123" },
        payment_source: {
          type: "string",
          enum: ["store_credit", "jibimo", "sep", "mixed", "unknown"],
        },
        wallet_refund: {
          allOf: [{ $ref: "#/components/schemas/AdminOrderVerifiedWalletRefund" }],
          nullable: true,
        },
      },
      required: ["order_id", "payment_source", "wallet_refund"],
    },
    AdminSepCancelToWalletResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        success: { type: "boolean", enum: [true] },
        order_id: { type: "string", example: "order_123" },
        status: { type: "string", enum: ["completed"] },
        already_processed: { type: "boolean" },
        recovered: { type: "boolean" },
        payment_source: {
          type: "string",
          enum: ["store_credit", "jibimo", "sep", "mixed", "unknown"],
        },
        refund: { $ref: "#/components/schemas/CancelOrderToWalletRefund" },
        store_credit: { $ref: "#/components/schemas/CancelOrderToWalletStoreCredit" },
        destination: {
          allOf: [{ $ref: "#/components/schemas/AdminSepCancelToWalletDestination" }],
          nullable: true,
        },
        audit: {
          allOf: [{ $ref: "#/components/schemas/AdminSepCancelToWalletAuditSummary" }],
          nullable: true,
        },
      },
      required: ["success", "order_id", "status", "already_processed", "payment_source", "refund"],
    },
    CancelOrderToWalletRefund: {
      type: "object",
      additionalProperties: false,
      properties: {
        settlement_type: { type: "string", enum: ["store_credit"] },
        amount: { type: "number", example: 1200000 },
        currency_code: { type: "string", example: "irr" },
      },
      required: ["settlement_type", "amount", "currency_code"],
    },
    CancelOrderToWalletStoreCredit: {
      type: "object",
      additionalProperties: false,
      properties: {
        account_id: { type: "string", example: "sc_acc_123" },
        transaction_id: { type: "string", example: "sc_trx_123" },
      },
    },
    CancelOrderToWalletResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        success: { type: "boolean", enum: [true] },
        order_id: { type: "string", example: "order_123" },
        status: { type: "string", enum: ["completed"] },
        already_processed: { type: "boolean", example: false },
        payment_source: {
          type: "string",
          enum: ["store_credit", "jibimo", "sep", "mixed", "unknown"],
        },
        refund: { $ref: "#/components/schemas/CancelOrderToWalletRefund" },
        store_credit: {
          $ref: "#/components/schemas/CancelOrderToWalletStoreCredit",
        },
      },
      required: ["success", "order_id", "status", "already_processed", "payment_source", "refund"],
    },

    LoyaltyStoreCreditAccount: {
      type: "object",
      additionalProperties: true,
      properties: {
        id: { type: "string", example: "sc_acc_123" },
        customer_id: { type: "string", nullable: true, example: "cus_123" },
        currency_code: { type: "string", example: "usd" },
        balance: {
          type: "number",
          description: "Returned by loyalty-plugin account-stat enrichment on list/retrieve and claim responses.",
        },
        code: { type: "string", nullable: true },
      },
    },
    LoyaltyStoreCreditAccountResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        store_credit_account: {
          $ref: "#/components/schemas/LoyaltyStoreCreditAccount",
        },
      },
      required: ["store_credit_account"],
    },
    LoyaltyStoreCreditAccountsResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        store_credit_accounts: {
          type: "array",
          items: { $ref: "#/components/schemas/LoyaltyStoreCreditAccount" },
        },
        count: { type: "number" },
        offset: { type: "number" },
        limit: { type: "number" },
      },
      required: ["store_credit_accounts", "count", "offset", "limit"],
    },
    LoyaltyStoreCreditTransactionsResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        transactions: {
          type: "array",
          items: { type: "object", additionalProperties: true },
        },
        count: { type: "number" },
        offset: { type: "number" },
        limit: { type: "number" },
      },
      required: ["transactions", "count", "offset", "limit"],
    },
    LoyaltyCartResponse: {
      type: "object",
      additionalProperties: false,
      properties: { cart: { type: "object", additionalProperties: true } },
      required: ["cart"],
    },
    StorePaymentProvider: {
      type: "object",
      additionalProperties: true,
      properties: {
        id: { type: "string", example: "pp_sep_sep" },
        is_enabled: { type: "boolean" },
        min_amount: {
          type: "integer",
          description: "Inclusive minimum SEP payment amount in integer Rial (irr). Included for pp_sep_sep.",
          example: 10000,
        },
        max_amount: {
          type: "integer",
          description: "Inclusive maximum SEP payment amount in integer Rial (irr). Included for pp_sep_sep.",
          example: 1000000000,
        },
      },
      required: ["id"],
    },
    StorePaymentProviderListResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        payment_providers: {
          type: "array",
          items: { $ref: "#/components/schemas/StorePaymentProvider" },
        },
        count: { type: "integer" },
        offset: { type: "integer" },
        limit: { type: "integer" },
      },
      required: ["payment_providers", "count", "offset", "limit"],
    },
    StartSepPaymentInput: zodToJsonSchema(startSepPaymentInputSchema),
    CompleteCartWithStoreCreditInput: zodToJsonSchema(completeCartWithStoreCreditInputSchema),
    RefreshCartPricingResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        cart: { type: "object", additionalProperties: true },
        quote_revision: { type: "string", example: "cqv1_0123456789abcdef" },
        price_changed: { type: "boolean" },
      },
      required: ["cart", "quote_revision", "price_changed"],
    },
    CartQuoteConflictResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        type: { type: "string", enum: ["conflict"] },
        code: { type: "string", enum: ["cart_price_changed"] },
        message: { type: "string" },
        cart: { type: "object", additionalProperties: true },
        quote_revision: { type: "string", example: "cqv1_0123456789abcdef" },
        previous_total: { type: "integer", description: "Previous payable cart total in integer Rial (irr)." },
        current_total: { type: "integer", description: "Refreshed payable cart total in integer Rial (irr)." },
        currency_code: { type: "string", example: "irr" },
      },
      required: ["type", "code", "message", "cart", "quote_revision", "previous_total", "current_total", "currency_code"],
    },
    SepPaymentAttemptBlockedResponse: {
      type: "object",
      additionalProperties: false,
      required: ["code", "attempt_id", "retry_wait_seconds", "message"],
      properties: {
        code: { type: "string", enum: ["SEP_PAYMENT_ATTEMPT_BLOCKED"] },
        attempt_id: { type: "string" },
        retry_wait_seconds: {
          type: "integer",
          nullable: true,
          minimum: 1,
          description: "Rounded-up seconds until the first fallback check, when it is still in the future.",
        },
        message: { type: "string" },
      },
    },
    SepPaymentIssuanceFailedResponse: {
      type: "object",
      additionalProperties: false,
      required: ["code", "message"],
      properties: {
        code: { type: "string", enum: ["SEP_PAYMENT_ISSUANCE_FAILED"] },
        message: { type: "string" },
      },
    },
    WalletTopUpIssuanceFailedResponse: {
      type: "object",
      additionalProperties: false,
      required: ["code", "message", "top_up"],
      properties: {
        code: { type: "string", enum: ["SEP_PAYMENT_ISSUANCE_FAILED"] },
        message: { type: "string" },
        top_up: { $ref: "#/components/schemas/WalletTopUp" },
      },
    },
    Wallet: {
      type: "object",
      additionalProperties: false,
      properties: {
        account: {
          oneOf: [{ $ref: "#/components/schemas/LoyaltyStoreCreditAccount" }, { type: "null" }],
        },
        accounts: {
          type: "array",
          items: { $ref: "#/components/schemas/LoyaltyStoreCreditAccount" },
        },
        balance: { type: "number", example: 120000 },
        currency_code: { type: "string", nullable: true, example: "irr" },
      },
      required: ["account", "accounts", "balance", "currency_code"],
    },
    WalletResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        wallet: { $ref: "#/components/schemas/Wallet" },
        top_up: {
          type: "object",
          additionalProperties: false,
          properties: {
            methods: {
              type: "object",
              additionalProperties: false,
              properties: {
                sep: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    enabled: { type: "boolean" },
                    eligible: { type: "boolean" },
                    min_amount: { type: "integer" },
                    max_amount: { type: "integer" },
                  },
                  required: ["enabled", "eligible", "min_amount", "max_amount"],
                },
                mock: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    enabled: { type: "boolean" },
                  },
                  required: ["enabled"],
                },
              },
              required: ["sep", "mock"],
            },
          },
          required: ["methods"],
        },
      },
      required: ["wallet"],
    },
    WalletTransaction: {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { type: "string" },
        type: {
          type: "string",
          enum: ["wallet_top_up", "wallet_payment", "order_cancellation_refund", "manual_credit", "manual_debit"],
        },
        direction: { type: "string", enum: ["credit", "debit"] },
        amount: { type: "number", description: "Transaction amount in Rial." },
        currency_code: { type: "string", example: "irr" },
        status: { type: "string", nullable: true },
        description: { type: "string", nullable: true },
        reference: { type: "string", nullable: true },
        order_id: { type: "string", nullable: true },
        order_display_id: {
          oneOf: [{ type: "number" }, { type: "string" }, { type: "null" }],
        },
        created_at: { type: "string", format: "date-time" },
        metadata: {
          type: "object",
          nullable: true,
          additionalProperties: true,
        },
      },
      required: ["id", "type", "direction", "amount", "currency_code", "created_at"],
    },
    WalletTransactionsResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        transactions: {
          type: "array",
          items: { $ref: "#/components/schemas/WalletTransaction" },
        },
        count: { type: "number" },
        limit: { type: "number" },
        offset: { type: "number" },
      },
      required: ["transactions", "count", "limit", "offset"],
    },
    CompletedCheckoutOutcome: {
      type: "object",
      additionalProperties: false,
      required: ["method", "status", "order_id", "result_id"],
      properties: {
        method: { type: "string", nullable: true, enum: ["sep", "wallet", "jibimo", null] },
        status: { type: "string", enum: ["confirmed", "pending", "review"] },
        order_id: { type: "string", nullable: true },
        result_id: { type: "string", nullable: true },
      },
    },
    CompleteCartWithStoreCreditResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        success: { type: "boolean", description: "Whether wallet checkout is confirmed." },
        checkout_outcome: { $ref: "#/components/schemas/CompletedCheckoutOutcome" },
        cart_id: { type: "string", example: "cart_123" },
        order_id: { type: "string", nullable: true, example: "order_123" },
        order: {
          nullable: true,
          oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }],
        },
        already_completed: { type: "boolean" },
        wallet: { $ref: "#/components/schemas/Wallet" },
      },
      required: ["success", "cart_id", "order_id", "order", "already_completed", "wallet"],
    },
    LoyaltyCreateStoreCreditAccountInput: {
      type: "object",
      additionalProperties: false,
      properties: {
        currency_code: { type: "string" },
        customer_id: { type: "string" },
        metadata: {
          type: "object",
          nullable: true,
          additionalProperties: true,
        },
      },
      required: ["currency_code"],
    },
    LoyaltyCreditStoreCreditAccountInput: {
      type: "object",
      additionalProperties: false,
      properties: { amount: { type: "number" }, note: { type: "string" } },
      required: ["amount"],
    },
    LoyaltyClaimStoreCreditAccountInput: {
      type: "object",
      additionalProperties: false,
      properties: { code: { type: "string" } },
      required: ["code"],
    },
    LoyaltyAddStoreCreditsToCartInput: {
      type: "object",
      additionalProperties: false,
      properties: { amount: { type: "number" } },
    },
    PaymentResultStatus: paymentResultStatusSchema,
    PaymentResultPayment: {
      type: "object",
      additionalProperties: false,
      properties: {
        provider: { type: "string", example: "jibimo" },
        amount: { type: "number", nullable: true },
        currency_code: { type: "string", nullable: true, example: "irr" },
        reference_id: {
          type: "string",
          nullable: true,
          example: "mock_ref_123",
        },
        tracking_id: {
          type: "string",
          nullable: true,
          example: "mock_jibimo_trx_123",
        },
        order_id: { type: "string", nullable: true, example: "order_123" },
        cart_id: { type: "string", description: "Cart associated with a confirmed order when requested by its owner." },
      },
      required: ["provider", "amount", "currency_code", "reference_id", "tracking_id", "order_id"],
    },
    PaymentResultResponse: {
      type: "object",
      additionalProperties: false,
      properties: {
        success: { type: "boolean" },
        status: { $ref: "#/components/schemas/PaymentResultStatus" },
        message: { type: "string", example: "پرداخت با موفقیت انجام شد." },
        tracking_id: { type: "string", description: "Stable Store tracking code on every authorized SEP result." },
        bank_tracking_id: { type: "string", nullable: true, description: "Bank tracking code when its gateway mapping is confirmed." },
        payment_review_required: { type: "boolean", description: "Current SEP discrepancy, independent of the historical payment outcome." },
        payment: { $ref: "#/components/schemas/PaymentResultPayment" },
      },
      required: ["success", "status", "message"],
    },
  },
  securitySchemes: {
    adminBearerAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "Admin bearer token for protected Admin API routes.",
    },
    customerBearerAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "Customer bearer token for protected Store API customer routes.",
    },
    adminSession: {
      type: "apiKey",
      in: "cookie",
      name: "connect.sid",
      description: "Admin session cookie used by the Medusa dashboard.",
    },
    customerSession: {
      type: "apiKey",
      in: "cookie",
      name: "connect.sid",
      description: "Customer session cookie, when session auth is enabled.",
    },
    adminApiKey: {
      type: "apiKey",
      in: "header",
      name: "x-medusa-access-token",
      description: "Admin API key, when configured and required by the route.",
    },
    publishableApiKey: {
      type: "apiKey",
      in: "header",
      name: "x-publishable-api-key",
      description: "Publishable API key for Store API routes that require one.",
    },
  },
})

export const createOpenApiDocument = (): OpenApiDocument => {
  const medusaVersion = getMedusaVersion()
  const paths: OpenApiDocument["paths"] = {}
  const middlewareMetadata = collectMedusaMiddlewareMetadata()

  for (const routeRoot of getRouteRoots()) {
    for (const routeFilePath of scanRouteFiles(routeRoot.root)) {
      const relativeDir = path.relative(routeRoot.root, path.dirname(routeFilePath))
      const apiPath = toOpenApiPath(relativeDir)

      if (!apiPath.startsWith("/store") && !apiPath.startsWith("/admin") && !apiPath.startsWith("/payment/gateways") && !apiPath.startsWith("/payment/wallet")) {
        continue
      }

      const methods = getRouteMethods(routeFilePath)

      if (!methods.size) {
        continue
      }

      paths[apiPath] ??= {}

      for (const method of methods) {
        paths[apiPath][method] = createOperation({
          apiPath,
          method,
          source: routeRoot.source,
          custom: routeRoot.custom,
          middleware: getMiddlewareForRoute(apiPath, method, middlewareMetadata),
        })
      }
    }
  }

  return {
    openapi: "3.0.3",
    info: {
      title: "Medusa Backend API",
      version: medusaVersion,
      description: [
        `Development-only OpenAPI document generated from installed Medusa ${medusaVersion} route files, Medusa zod route validators, and this app's src/api routes.`,
        "Project-specific request and response schemas are included only where they are backed by existing validators or stable handler return values.",
      ].join(" "),
    },
    servers: [
      {
        url: "http://localhost:9000",
        description: "Local Medusa backend",
      },
    ],
    externalDocs: {
      description: "Official Medusa API Reference",
      url: "https://docs.medusajs.com/api",
    },
    tags: [
      {
        name: "Store API",
        description: "Core Medusa Store API routes under /store.",
      },
      {
        name: "Admin API",
        description: "Core Medusa Admin API routes under /admin.",
      },
      {
        name: "Store API (custom)",
        description: "Application custom Store API routes under src/api/store.",
      },
      {
        name: "Admin API (custom)",
        description: "Application custom Admin API routes under src/api/admin.",
      },
      { name: "Auth", description: "Authentication routes and flows." },
      { name: "Customer", description: "Customer routes." },
      { name: "Cart", description: "Cart routes." },
      {
        name: "Store Credit",
        description: "Store credit account and wallet routes from @medusajs/loyalty-plugin.",
      },
      {
        name: "Payment",
        description: "Payment provider, gateway callback, and payment result routes.",
      },
      {
        name: "Public gateway",
        description: "Browser-facing payment gateway return, mock, success, and failure routes outside the protected Store API.",
      },
      { name: "Product", description: "Product routes." },
      { name: "Order", description: "Order routes." },
      {
        name: "OTP",
        description: "Project-specific phone OTP authentication routes.",
      },
    ],
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
    components: createComponents(),
    "x-generatedBy": "apps/backend/src/api/openapi.ts",
    "x-generationNotes": [
      "Swagger UI is served at /swagger and the complete JSON document is served at /api-docs only when NODE_ENV is development/local/test or ENABLE_API_DOCS=true.",
      "Core Medusa route paths and HTTP methods are discovered from @medusajs/medusa/dist/api.",
      "Loyalty plugin route paths and HTTP methods are discovered from @medusajs/loyalty-plugin's built .medusa server API files; project wallet wrapper routes are documented from src/api handlers.",
      "Core Medusa request body and query schemas are best-effort conversions from registered zod validators; schemas that cannot be safely converted are omitted with x-schemaNotes.",
      "Project-specific OTP schemas are manual OpenAPI components derived from the route zod validators and OTP service return type.",
      "Project-specific payment schemas document the mock Jibimo gateway, callback redirect, and safe payment-result API.",
      "Core Medusa response schemas are not inferred because this project does not ship a local official Medusa OpenAPI response schema bundle.",
    ],
  }
}
