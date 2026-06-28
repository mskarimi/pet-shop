import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../../../../modules/payment-jibimo/utils"

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]!))

const hasPaymentSessionForTrx = async (payment: IPaymentModuleService, trx: string): Promise<boolean> => {
  const sessions = await payment.listPaymentSessions(
    { provider_id: JIBIMO_PAYMENT_PROVIDER_ID },
    { take: 100, order: { created_at: "DESC" } } as never
  )

  return sessions.some((session) => session.data?.trx === trx)
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (process.env.NODE_ENV === "production" || process.env.JIBIMO_MOCK_ENABLED === "false") {
    res.status(404).json({ message: "Not found" })
    return
  }

  const trx = typeof req.query.trx === "string" ? req.query.trx : ""
  if (!trx || !trx.startsWith("mock_jibimo_trx_")) {
    res.status(400).send("Invalid mock Jibimo transaction")
    return
  }

  const payment = req.scope.resolve<IPaymentModuleService>(Modules.PAYMENT)
  const validTrx = await hasPaymentSessionForTrx(payment, trx)
  if (!validTrx) {
    res.status(404).send("Mock Jibimo transaction was not found")
    return
  }

  const safeTrx = escapeHtml(trx)
  const callback = `/payment/gateways/jibimo/callback?trx=${encodeURIComponent(trx)}`

  res.type("html").send(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>Mock Jibimo</title><style>body{font-family:sans-serif;max-width:560px;margin:48px auto;padding:24px}a{display:block;margin:12px 0;padding:14px;border-radius:12px;text-decoration:none;color:white;text-align:center;font-weight:700}.ok{background:#059669}.fail{background:#dc2626}.cancel{background:#64748b}</style></head><body><h1>درگاه آزمایشی جیبیمو</h1><p>شناسه تراکنش: <code>${safeTrx}</code></p><a class="ok" href="${callback}&mock_status=success">پرداخت موفق</a><a class="fail" href="${callback}&mock_status=failed">پرداخت ناموفق</a><a class="cancel" href="${callback}&mock_status=canceled">انصراف از پرداخت</a></body></html>`)
}
