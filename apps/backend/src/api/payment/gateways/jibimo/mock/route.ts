import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService, PaymentSessionDTO } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { findJibimoSessionByTrx } from "../../../../../modules/payment-jibimo/completion/mock-verifier"
import { findMockJibimoTransaction, updateMockJibimoTransactionStatus, type StoredMockJibimoTransaction } from "../../../../../modules/payment-jibimo/mock-client"
import { buildCallbackUrl } from "../../../../../modules/payment-jibimo/utils"
import type { JibimoPaymentStatus } from "../../../../../modules/payment-jibimo/types"
import { isMockPaymentEnabled } from "../../../../../modules/payment-jibimo/config"

const allowedMockStatuses = new Set<JibimoPaymentStatus>(["success", "failed", "canceled", "expired"])

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!))

const normalizeMetadata = (metadata: unknown): Record<string, unknown> | undefined =>
  metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata as Record<string, unknown> : undefined

const getPurpose = (transaction?: StoredMockJibimoTransaction | null, session?: PaymentSessionDTO | null): string => {
  const metadata = normalizeMetadata(transaction?.metadata) ?? normalizeMetadata(session?.data?.metadata)
  const metadataPurpose = typeof metadata?.purpose === "string" ? metadata.purpose : undefined
  const dataPurpose = typeof session?.data?.purpose === "string" ? session.data.purpose : undefined
  const contextType = typeof session?.data?.context_type === "string" ? session.data.context_type : undefined

  return transaction?.purpose ?? metadataPurpose ?? dataPurpose ?? contextType ?? "order_payment"
}

const fallbackReturnUrl = (req: MedusaRequest, purpose: string): string => {
  const configuredBackendUrl = (process.env.BACKEND_PUBLIC_URL ?? "").replace(/\/$/, "")
  const requestBackendUrl = `${req.protocol}://${req.get("host")}`.replace(/\/$/, "")
  const backendUrl = configuredBackendUrl || requestBackendUrl

  return purpose === "wallet_top_up"
    ? `${backendUrl}/payment/wallet/jibimo/callback`
    : buildCallbackUrl(backendUrl)
}

const appendQueryParams = (url: string, params: Record<string, string>): string => {
  const parsed = new URL(url, "http://localhost")
  Object.entries(params).forEach(([key, value]) => parsed.searchParams.set(key, value))

  if (url.startsWith("/")) {
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  }

  return parsed.toString()
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!isMockPaymentEnabled()) {
    res.status(404).json({ message: "Not found" })
    return
  }

  const trx = typeof req.query.trx === "string" ? req.query.trx : ""
  if (!trx) {
    res.status(400).send("Missing mock Jibimo transaction")
    return
  }

  if (!trx.startsWith("mock_jibimo_trx_")) {
    res.status(400).send("Invalid mock Jibimo transaction")
    return
  }

  const payment = req.scope.resolve<IPaymentModuleService>(Modules.PAYMENT)
  const [transaction, session] = await Promise.all([
    Promise.resolve(findMockJibimoTransaction(trx)),
    findJibimoSessionByTrx(payment, trx),
  ])

  if (!transaction && !session) {
    res.status(404).send("Mock Jibimo transaction was not found")
    return
  }

  const logger = req.scope.resolve("logger")
  const purpose = getPurpose(transaction, session)
  const storedReturnUrl = transaction?.returnUrl ?? (typeof session?.data?.return_url === "string" ? session.data.return_url : undefined)
  const returnUrl = storedReturnUrl ?? fallbackReturnUrl(req, purpose)
  if (!storedReturnUrl) {
    logger.warn(`Mock Jibimo transaction ${trx} is missing return_url; using ${returnUrl}`)
  }

  const amount = transaction?.amount ?? session?.data?.amount ?? session?.amount ?? "-"
  const currency = transaction?.currencyCode ?? (typeof session?.data?.currency_code === "string" ? session.data.currency_code : undefined) ?? session?.currency_code ?? "-"
  const reference = transaction?.reference ?? (typeof session?.data?.reference === "string" ? session.data.reference : undefined) ?? "-"
  const status = transaction?.status ?? (typeof session?.data?.mock_status === "string" ? session.data.mock_status : "pending")
  const mockStatus = typeof req.query.mock_status === "string" ? req.query.mock_status : ""
  if (mockStatus) {
    if (!allowedMockStatuses.has(mockStatus as JibimoPaymentStatus)) {
      res.status(400).send("Invalid mock Jibimo status")
      return
    }

    updateMockJibimoTransactionStatus(trx, mockStatus as JibimoPaymentStatus)
    res.redirect(appendQueryParams(returnUrl, { trx, mock_status: mockStatus }))
    return
  }

  const callbackBase = appendQueryParams(`${req.path}`, { trx })

  const safeTrx = escapeHtml(trx)
  const safeAmount = escapeHtml(String(amount))
  const safeCurrency = escapeHtml(String(currency))
  const safeReference = escapeHtml(reference)
  const safePurpose = escapeHtml(purpose)
  const safeStatus = escapeHtml(status)
  const successUrl = escapeHtml(appendQueryParams(callbackBase, { mock_status: "success" }))
  const failedUrl = escapeHtml(appendQueryParams(callbackBase, { mock_status: "failed" }))
  const canceledUrl = escapeHtml(appendQueryParams(callbackBase, { mock_status: "canceled" }))

  updateMockJibimoTransactionStatus(trx, "pending")

  res.type("html").send(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>Mock Jibimo</title><style>body{font-family:sans-serif;max-width:560px;margin:48px auto;padding:24px}a{display:block;margin:12px 0;padding:14px;border-radius:12px;text-decoration:none;color:white;text-align:center;font-weight:700}.ok{background:#059669}.fail{background:#dc2626}.cancel{background:#64748b}code{direction:ltr;unicode-bidi:bidi-override}</style></head><body><h1>درگاه آزمایشی جیبیمو</h1><p>شناسه تراکنش: <code>${safeTrx}</code></p><p>مبلغ: <strong>${safeAmount}</strong> ${safeCurrency}</p><p>Reference: <code>${safeReference}</code></p><p>Purpose: <code>${safePurpose}</code></p><p>Status: <code>${safeStatus}</code></p><a class="ok" href="${successUrl}">پرداخت موفق</a><a class="fail" href="${failedUrl}">پرداخت ناموفق</a><a class="cancel" href="${canceledUrl}">انصراف از پرداخت</a></body></html>`)
}
