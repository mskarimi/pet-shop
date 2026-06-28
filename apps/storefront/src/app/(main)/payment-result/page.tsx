import { Metadata } from "next"

import { t } from "@lib/i18n"
import { PaymentResultView } from "@views/payment-result"

export const metadata: Metadata = {
  title: t("metadata.paymentResult.title"),
  description: t("metadata.paymentResult.description"),
}

type PaymentResultPageProps = {
  searchParams: Promise<{
    result_id?: string | string[]
  }>
}

export default async function PaymentResultPage({
  searchParams,
}: PaymentResultPageProps) {
  const params = await searchParams
  const resultId = Array.isArray(params.result_id)
    ? params.result_id[0]
    : params.result_id

  return <PaymentResultView resultId={resultId} />
}
