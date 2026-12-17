"use client"

import { useEffect, useMemo, useRef } from "react"

import { clearConfirmedPaymentCart } from "@lib/data/payment"
import { useTranslate } from "@lib/i18n/client"
import { clearActiveCartQueryState } from "@queries/cart-cache"
import { queryKeys } from "@queries/keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
} from "@queries/session-cache"
import { useWalletTopUpStatusQuery, WALLET_TOP_UP_POLL_LIMIT } from "@queries/wallet"
import { normalizeWalletTopUpHistoryStatus } from "@views/wallet/utils/top-up-history"
import { useQueryClient } from "@tanstack/react-query"

import { PaymentResultCard } from "./components/payment-result-card"
import { PaymentResultSessionCard } from "./components/payment-result-session-card"
import { WalletTopUpResultCard } from "./components/wallet-top-up-result-card"
import { usePaymentResultQuery } from "./services/use-payment-result"
import { usePaymentResultSessionRecovery } from "./services/use-payment-result-session"

import type { PaymentResultStatus } from "./types"

type PaymentResultViewProps = {
  resultId?: string
  walletOrderId?: string
  walletTopUpMode?: boolean
  walletTopUpId?: string
}

const statuses: PaymentResultStatus[] = [
  "success",
  "failed",
  "canceled",
  "expired",
  "pending",
  "unknown",
  "wallet_credited",
  "review",
  "unpaid",
]

const normalizeStatus = (status?: string): PaymentResultStatus =>
  statuses.includes(status as PaymentResultStatus)
    ? (status as PaymentResultStatus)
    : "unknown"

export function PaymentResultView({
  resultId,
  walletOrderId,
  walletTopUpMode = false,
  walletTopUpId,
}: PaymentResultViewProps) {
  const { t } = useTranslate()
  const queryClient = useQueryClient()
  const isProtectedCheckoutResult =
    !walletTopUpMode && Boolean(resultId?.startsWith("ckad_"))
  const isProtectedWalletTopUpResult =
    walletTopUpMode && Boolean(walletTopUpId)
  const requiresCustomerSession =
    isProtectedCheckoutResult || isProtectedWalletTopUpResult
  const protectedTargetId = isProtectedWalletTopUpResult
    ? walletTopUpId
    : isProtectedCheckoutResult
      ? resultId
      : undefined
  const sessionRecovery = usePaymentResultSessionRecovery({
    requiresAuth: requiresCustomerSession,
    targetId: protectedTargetId,
  })
  const query = usePaymentResultQuery(walletTopUpMode ? undefined : resultId, {
    enabled:
      !isProtectedCheckoutResult || sessionRecovery.status === "authenticated",
  })
  const walletTopUpQuery = useWalletTopUpStatusQuery(
    walletTopUpMode ? walletTopUpId : undefined,
    {
      enabled:
        !isProtectedWalletTopUpResult ||
        sessionRecovery.status === "authenticated",
    },
  )
  const clearedResultIdRef = useRef<string | null>(null)
  const invalidatedWalletTopUpOutcomeRef = useRef<string | null>(null)

  const labels = useMemo(
    () => ({
      amount: t("paymentResult.amount"),
      status: t("paymentResult.status"),
      provider: t("paymentResult.provider"),
      trackingId: t("paymentResult.trackingId"),
      storeTrackingId: t("paymentResult.storeTrackingId"),
      bankTrackingId: t("paymentResult.bankTrackingId"),
      bankTrackingPending: t("paymentResult.bankTrackingPending"),
      paymentReview: t("paymentResult.paymentReview"),
      referenceId: t("paymentResult.referenceId"),
      orderId: t("paymentResult.orderId"),
      retry: t("paymentResult.retry"),
      viewOrder: t("paymentResult.viewOrder"),
      backToCheckout: t("paymentResult.backToCheckout"),
      viewCart: t("paymentResult.viewCart"),
      goHome: t("paymentResult.goHome"),
      statusValues: {
        success: t("paymentResult.statusValues.success"),
        failed: t("paymentResult.statusValues.failed"),
        canceled: t("paymentResult.statusValues.canceled"),
        expired: t("paymentResult.statusValues.expired"),
        pending: t("paymentResult.statusValues.pending"),
        unknown: t("paymentResult.statusValues.unknown"),
        wallet_credited: t("paymentResult.statusValues.wallet_credited"),
        review: t("paymentResult.statusValues.review"),
        unpaid: t("paymentResult.statusValues.unpaid"),
      },
    }),
    [t],
  )

  useEffect(() => {
    if (sessionRecovery.status !== "authenticated") {
      return
    }

    const topUp = walletTopUpQuery.data?.top_up

    if (!walletTopUpMode || !topUp?.id) {
      return
    }

    const normalizedStatus = normalizeWalletTopUpHistoryStatus(topUp.status)
    const outcomeKey = `${topUp.id}:${normalizedStatus}`

    if (invalidatedWalletTopUpOutcomeRef.current === outcomeKey) {
      return
    }

    invalidatedWalletTopUpOutcomeRef.current = outcomeKey

    if (normalizedStatus === "succeeded") {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.storeCreditAccounts,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.topUpsAll }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.wallet.transactionsAll,
        }),
      ])
      return
    }

    void queryClient.invalidateQueries({ queryKey: queryKeys.wallet.topUpsAll })
  }, [
    queryClient,
    sessionRecovery.status,
    walletTopUpMode,
    walletTopUpQuery.data?.top_up,
  ])

  useEffect(() => {
    const payment = query.data?.payment
    const orderId = payment?.order_id?.trim()
    const canClearConfirmedCart =
      !isProtectedCheckoutResult || sessionRecovery.status === "authenticated"
    const shouldClearCart =
      !walletTopUpMode &&
      canClearConfirmedCart &&
      query.data?.status === "success" &&
      Boolean(orderId) &&
      Boolean(resultId)

    if (!shouldClearCart || clearedResultIdRef.current === resultId) {
      return
    }

    clearedResultIdRef.current = resultId ?? null

    if (!resultId) return
    const sessionEpoch = getSessionCacheEpoch(queryClient)
    void clearConfirmedPaymentCart(resultId)
      .then((cleared) => {
        if (!isCurrentSessionCacheEpoch(queryClient, sessionEpoch)) {
          return undefined
        }

        return cleared ? clearActiveCartQueryState(queryClient) : undefined
      })
      .catch(async () => {
        if (!isCurrentSessionCacheEpoch(queryClient, sessionEpoch)) {
          return
        }

        await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
        clearedResultIdRef.current = null
      })
  }, [
    isProtectedCheckoutResult,
    query.data?.payment,
    query.data?.status,
    queryClient,
    resultId,
    sessionRecovery.status,
    walletTopUpMode,
  ])

  const renderSessionGateShell = (content: React.ReactNode) => (
    <main className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16" dir="rtl">
      <div className="mx-auto max-w-2xl">{content}</div>
    </main>
  )

  const renderSessionGate = ({
    signInDescription,
    callbackPath,
  }: {
    signInDescription: string
    callbackPath: string
  }) => {
    if (sessionRecovery.status === "unauthenticated") {
      return renderSessionGateShell(
        <PaymentResultSessionCard
          mode="sign_in"
          title={t("paymentResult.sessionSignInTitle")}
          description={signInDescription}
          actionLabel={t("paymentResult.signInAction")}
          homeLabel={t("paymentResult.goHome")}
          signInHref={`/account?callbackUrl=${encodeURIComponent(callbackPath)}`}
        />,
      )
    }

    if (sessionRecovery.status === "error") {
      return renderSessionGateShell(
        <PaymentResultSessionCard
          mode="error"
          title={t("paymentResult.sessionCheckErrorTitle")}
          description={t("paymentResult.sessionCheckErrorDescription")}
          actionLabel={t("paymentResult.sessionRetryAction")}
          homeLabel={t("paymentResult.goHome")}
          isRetrying={sessionRecovery.isRetrying}
          onRetry={sessionRecovery.retry}
        />,
      )
    }

    return null
  }

  if (walletTopUpMode) {
    if (isProtectedWalletTopUpResult && walletTopUpId) {
      if (sessionRecovery.status === "checking") {
        return renderSessionGateShell(
          <WalletTopUpResultCard status="unknown" isLoading />,
        )
      }

      const gate = renderSessionGate({
        signInDescription: t("paymentResult.walletSessionSignInDescription"),
        callbackPath: `/payment-result?type=wallet_top_up&top_up_id=${encodeURIComponent(walletTopUpId)}`,
      })
      if (gate) {
        return gate
      }
    }

    const topUp = walletTopUpQuery.data?.top_up
    const status = walletTopUpId
      ? walletTopUpQuery.isError
        ? "unknown"
        : topUp
          ? normalizeWalletTopUpHistoryStatus(topUp.status)
          : "unknown"
      : "unknown"
    const description = !walletTopUpId
      ? t("wallet.result.unknown.missingIdDescription")
      : walletTopUpQuery.isError
        ? t("wallet.result.unknown.errorDescription")
        : status === "failed" && topUp?.failure_reason === "payment_expired_unpaid"
          ? t("wallet.result.failed.expiredDescription")
          : status === "failed" && topUp?.failure_reason === "payment_verify_expired"
            ? t("wallet.result.failed.verifyExpiredDescription")
            : (status === "pending" || status === "processing") &&
                [
                  "reversal_conflict_requires_reconciliation",
                  "gateway_discrepancy_requires_review",
                  "late_payment_requires_reconciliation",
                  "gateway_reconciliation_requires_review",
                ].includes(topUp?.failure_reason ?? "")
              ? t("wallet.result.checking.reviewDescription")
              : undefined

    const dataUpdateCount = queryClient.getQueryState(
      queryKeys.wallet.topUp(walletTopUpId),
    )?.dataUpdateCount ?? 0
    const pollingExhausted =
      (status === "pending" || status === "processing") &&
      dataUpdateCount >= WALLET_TOP_UP_POLL_LIMIT

    return (
      <main
        className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
        dir="rtl"
      >
        <div className="mx-auto max-w-2xl">
          <WalletTopUpResultCard
            status={status}
            topUp={topUp}
            isLoading={Boolean(walletTopUpId) && walletTopUpQuery.isPending}
            description={description}
            pollingExhausted={pollingExhausted}
            isRefreshing={walletTopUpQuery.isFetching}
            onRefresh={() => {
              void walletTopUpQuery.refetch()
            }}
          />
        </div>
      </main>
    )
  }

  if (walletOrderId) {
    return (
      <main
        className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
        dir="rtl"
      >
        <div className="mx-auto max-w-2xl">
          <PaymentResultCard
            status="success"
            title={t("paymentResult.successTitle")}
            description={t("paymentResult.successDescription")}
            detailsTitle={t("paymentResult.paymentDetails")}
            labels={labels}
            result={{
              success: true,
              status: "success",
              message: t("paymentResult.successDescription"),
              payment: {
                provider: "wallet",
                amount: null,
                currency_code: null,
                reference_id: null,
                tracking_id: null,
                order_id: walletOrderId,
              },
            }}
          />
        </div>
      </main>
    )
  }

  if (!resultId) {
    return (
      <main
        className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
        dir="rtl"
      >
        <div className="mx-auto max-w-2xl">
          <PaymentResultCard
            status="unknown"
            title={t("paymentResult.unknownTitle")}
            description={t("paymentResult.missingResultId")}
            detailsTitle={t("paymentResult.paymentDetails")}
            labels={labels}
            showRecoveryActions
          />
        </div>
      </main>
    )
  }

  if (isProtectedCheckoutResult && resultId) {
    if (sessionRecovery.status === "checking") {
      return (
        <main
          className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
          dir="rtl"
        >
          <div className="mx-auto max-w-2xl rounded-[2rem] bg-white p-8 text-center shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
            <div className="mx-auto mb-5 h-16 w-16 animate-pulse rounded-full bg-slate-100" />
            <p className="text-base font-black text-slate-700">
              {t("paymentResult.loading")}
            </p>
          </div>
        </main>
      )
    }

    const gate = renderSessionGate({
      signInDescription: t("paymentResult.sessionSignInDescription"),
      callbackPath: `/payment-result?result_id=${encodeURIComponent(resultId)}`,
    })
    if (gate) {
      return gate
    }
  }

  if (query.isPending) {
    return (
      <main
        className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16"
        dir="rtl"
      >
        <div className="mx-auto max-w-2xl rounded-[2rem] bg-white p-8 text-center shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
          <div className="mx-auto mb-5 h-16 w-16 animate-pulse rounded-full bg-slate-100" />
          <p className="text-base font-black text-slate-700">
            {t("paymentResult.loading")}
          </p>
        </div>
      </main>
    )
  }

  const status = query.isError ? "unknown" : normalizeStatus(query.data?.status)
  const title = t(`paymentResult.${status}Title`)
  const description = query.isError
    ? t("paymentResult.apiError")
    : query.data?.message || t(`paymentResult.${status}Description`)

  return (
    <main className="min-h-[70vh] bg-slate-50 px-4 py-10 small:py-16" dir="rtl">
      <div className="mx-auto max-w-2xl">
        <PaymentResultCard
          status={status}
          title={title}
          description={description}
          detailsTitle={t("paymentResult.paymentDetails")}
          labels={labels}
          result={query.data}
          onRetry={() => query.refetch()}
        />
      </div>
    </main>
  )
}
