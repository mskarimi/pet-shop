import { Metadata } from "next"
import { redirect } from "next/navigation"

import { getAuthHeaders } from "@lib/data/cookies"

import { t } from "@lib/i18n"
import { PaymentResultView } from "@views/payment-result"

export const metadata: Metadata = {
  title: t("metadata.paymentResult.title"),
  description: t("metadata.paymentResult.description"),
}

type PaymentResultPageProps = {
  searchParams: Promise<{
    result_id?: string | string[]
    order_id?: string | string[]
    wallet_success?: string | string[]
    type?: string | string[]
    mode?: string | string[]
    payment_type?: string | string[]
    flow?: string | string[]
    top_up_id?: string | string[]
    topUpId?: string | string[]
    top_up?: string | string[]
    id?: string | string[]
  }>
}

const firstParam = (value?: string | string[]) =>
  Array.isArray(value) ? value[0] : value

const WALLET_TOP_UP_TYPES = new Set([
  "wallet_top_up",
  "wallet-top-up",
  "walletTopUp",
])

export default async function PaymentResultPage({
  searchParams,
}: PaymentResultPageProps) {
  const params = await searchParams
  const resultId = firstParam(params.result_id)
  const orderId = firstParam(params.order_id)
  const walletSuccess = firstParam(params.wallet_success)

  const resultType =
    firstParam(params.type) ??
    firstParam(params.mode) ??
    firstParam(params.payment_type) ??
    firstParam(params.flow)
  const isWalletTopUp = resultType ? WALLET_TOP_UP_TYPES.has(resultType) : false
  if (!isWalletTopUp && resultId?.startsWith("ckad_") && !(await getAuthHeaders()).authorization) {
    const callback = `/payment-result?result_id=${encodeURIComponent(resultId)}`
    redirect(`/account?callbackUrl=${encodeURIComponent(callback)}`)
  }
  const walletTopUpId =
    firstParam(params.top_up_id) ??
    firstParam(params.topUpId) ??
    firstParam(params.top_up) ??
    firstParam(params.id)

  return (
    <PaymentResultView
      resultId={resultId}
      walletOrderId={!resultId && walletSuccess ? orderId : undefined}
      walletTopUpId={isWalletTopUp ? walletTopUpId : undefined}
      walletTopUpMode={isWalletTopUp}
    />
  )
}
