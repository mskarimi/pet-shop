import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { findJibimoSessionByTrx } from "../../../../../modules/payment-jibimo/completion/mock-verifier"
import { WALLET_TOP_UP_MODULE } from "../../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../../modules/wallet-top-up/service"

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]!))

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
  const session = await findJibimoSessionByTrx(payment, trx)
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const [topUp] = session ? [] : await topUpService.listWalletTopUps({ gateway_transaction_id: trx }, { take: 1 })
  if (!session && !topUp) {
    res.status(404).send("Mock Jibimo transaction was not found")
    return
  }

  const safeTrx = escapeHtml(trx)
  const returnUrl = session && typeof session.data?.return_url === "string" ? session.data.return_url : "/store/wallet/top-up/jibimo/callback"
  const callback = `${returnUrl}${returnUrl.includes("?") ? "&" : "?"}trx=${encodeURIComponent(trx)}`
  const amount = escapeHtml(String(session?.amount ?? (topUp as any).amount))
  const currency = escapeHtml(session?.currency_code ?? (topUp as any).currency_code)
  const reference = escapeHtml(session && typeof session.data?.reference === "string" ? session.data.reference : (topUp as any).payment_reference ?? "-")

  res.type("html").send(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>Mock Jibimo</title><style>body{font-family:sans-serif;max-width:560px;margin:48px auto;padding:24px}a{display:block;margin:12px 0;padding:14px;border-radius:12px;text-decoration:none;color:white;text-align:center;font-weight:700}.ok{background:#059669}.fail{background:#dc2626}.cancel{background:#64748b}</style></head><body><h1>درگاه آزمایشی جیبیمو</h1><p>شناسه تراکنش: <code>${safeTrx}</code></p><p>مبلغ: <strong>${amount}</strong> ${currency}</p><p>Reference: <code>${reference}</code></p><a class="ok" href="${callback}&mock_status=success">پرداخت موفق</a><a class="fail" href="${callback}&mock_status=failed">پرداخت ناموفق</a><a class="cancel" href="${callback}&mock_status=canceled">انصراف از پرداخت</a></body></html>`)
}
