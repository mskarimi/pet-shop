"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ShoppingBag } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import type { CartQuoteConflictPayload } from "@lib/api/services/carts"
import type { CompletedCheckoutOutcome } from "@lib/api/services/payment"
import {
  initiateJibimoCheckoutSession,
  initiateSepCheckout,
} from "@lib/data/payment"
import { convertToLocale } from "@lib/util/money"
import { usePaymentProvidersQuery } from "@queries/payment"
import { useTranslate } from "@lib/i18n/client"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import CartTotals from "@modules/common/components/cart-totals"
import { useCustomerQuery } from "@queries/customers"
import {
  useCurrentCartQuery,
  useDeleteCartLineItemMutation,
  useRefreshCartPricingMutation,
  useUpdateCartLineItemMutation,
} from "@queries/cart"
import {
  useCompleteCartWithStoreCreditMutation,
  useCustomerWalletQuery,
} from "@queries/wallet"
import { useIranRegionQuery } from "@queries/regions"

import { queryKeys } from "@queries/keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
} from "@queries/session-cache"

import {
  applyCheckoutAddress,
  CHECKOUT_CART_FIELDS,
  ensureFreeShippingMethod,
  ensurePaymentCollection,
  retrieveCheckoutCart,
} from "../services"
import { CheckoutAddressStep } from "./checkout-address-step"
import { CheckoutReviewStep } from "./checkout-review-step"
import {
  CheckoutPaymentMethod,
  PaymentMethodSelector,
} from "./payment-method-selector"
import {
  evaluateSepCheckoutEligibility,
  resolveCheckoutPaymentSelection,
} from "../utils/sep-limits"

type CheckoutStep = "address" | "review"

type TwoStepCheckoutProps = {
  cart: HttpTypes.StoreCart
  customer: HttpTypes.StoreCustomer
}

const DEBOUNCE_MS = 450
const paymentResultUrl = (resultId: string) => `/payment-result?result_id=${encodeURIComponent(resultId)}`
const walletResultUrl = (orderId: string) => `/payment-result?wallet_success=1&order_id=${encodeURIComponent(orderId)}`

function completedCheckoutUrl(outcome: CompletedCheckoutOutcome) {
  if (outcome.result_id) return paymentResultUrl(outcome.result_id)
  if (outcome.status === "confirmed" && outcome.method === "wallet" && outcome.order_id) {
    return walletResultUrl(outcome.order_id)
  }
}

export function TwoStepCheckout({ cart, customer }: TwoStepCheckoutProps) {
  const { t } = useTranslate("common")
  const { data: hydratedCart } = useCurrentCartQuery()
  const { data: hydratedCustomer } = useCustomerQuery()
  const { data: region } = useIranRegionQuery()
  const queryClient = useQueryClient()
  const updateLine = useUpdateCartLineItemMutation()
  const deleteLine = useDeleteCartLineItemMutation()
  const refreshPricing = useRefreshCartPricingMutation()
  const { mutateAsync: mutateUpdateLine, isPending: isUpdatingLine } = updateLine
  const { mutateAsync: mutateDeleteLine, isPending: isDeletingLine } = deleteLine
  const { mutateAsync: mutateRefreshPricing, isPending: isRefreshingQuote } = refreshPricing
  const walletQuery = useCustomerWalletQuery()
  const completeWithStoreCredit = useCompleteCartWithStoreCreditMutation()
  const [step, setStep] = useState<CheckoutStep>("address")
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    customer.addresses?.[0]?.id ?? "",
  )
  const [addressError, setAddressError] = useState<string | null>(null)
  const [addressLoading, setAddressLoading] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [quoteRevision, setQuoteRevision] = useState<string | null>(null)
  const [quoteChangeNotice, setQuoteChangeNotice] = useState<{
    title: string
    message: string
    tone: "warning" | "info"
  } | null>(null)
  const [preferredPaymentMethod, setSelectedPaymentMethod] =
    useState<CheckoutPaymentMethod | null>(null)
  const [draftQuantities, setDraftQuantities] = useState<
    Record<string, number>
  >({})
  const refreshRequestIdRef = useRef(0)
  const draftQuantitiesRef = useRef(draftQuantities)
  draftQuantitiesRef.current = draftQuantities

  const activeCart = hydratedCart ?? cart
  const activeCustomer = hydratedCustomer ?? customer
  const addresses = useMemo(
    () => activeCustomer.addresses ?? [],
    [activeCustomer.addresses],
  )
  const selectedAddress = addresses.find(({ id }) => id === selectedAddressId)
  const currencyCode = activeCart.currency_code ?? "irr"
  const items = useMemo(() => activeCart.items ?? [], [activeCart.items])

  const payableAmount = activeCart.total ?? null
  const isAuthenticated = Boolean(activeCustomer.id)
  const wallet = walletQuery.data?.wallet
  const walletBalance =
    typeof wallet?.balance === "number" ? wallet.balance : null
  const isWalletBalanceLoading = walletQuery.isLoading
  const walletBalanceError = walletQuery.isError
  const canUseWallet =
    isAuthenticated &&
    !isWalletBalanceLoading &&
    !walletBalanceError &&
    typeof walletBalance === "number" &&
    typeof payableAmount === "number" &&
    payableAmount > 0 &&
    walletBalance >= payableAmount
  const providers = usePaymentProvidersQuery(activeCart.region_id ?? "")
  const sepProvider =
    providers.data?.payment_providers.find(({ id }) => id === "pp_sep_sep") ??
    null
  const onlinePaymentEnabled =
    process.env.NODE_ENV === "development" &&
    (process.env.NEXT_PUBLIC_PAYMENT_PROVIDER_MODE ?? "mock") === "mock" &&
    Boolean(
      providers.data?.payment_providers.some(
        ({ id }) => id === "pp_jibimo_jibimo",
      ),
    )
  const hasPendingEdits =
    items.some(
      ({ id, quantity }) =>
        draftQuantities[id] !== undefined && draftQuantities[id] !== quantity,
    ) ||
    isUpdatingLine ||
    isDeletingLine
  const isQuoteAvailable =
    !isRefreshingQuote &&
    !refreshError &&
    !hasPendingEdits &&
    quoteRevision !== null &&
    typeof payableAmount === "number" &&
    Number.isSafeInteger(payableAmount)
  const sepEligibility = evaluateSepCheckoutEligibility({
    provider: sepProvider,
    isProvidersLoading: providers.isPending,
    isProvidersError: providers.isError,
    payableAmount,
    isQuoteAvailable,
  })
  const {
    availableMethods,
    selectedMethod: selectedPaymentMethod,
    shouldClearPreferred,
  } = resolveCheckoutPaymentSelection({
    preferredMethod: preferredPaymentMethod,
    sepEligible: sepEligibility.eligible,
    onlineEnabled: onlinePaymentEnabled,
    walletEligible: canUseWallet,
  })
  const canPay =
    items.length > 0 &&
    !hasPendingEdits &&
    !isRefreshingQuote &&
    !refreshError &&
    quoteRevision !== null &&
    !completeWithStoreCredit.isPending &&
    selectedPaymentMethod !== null

  useEffect(() => {
    if (shouldClearPreferred) {
      setSelectedPaymentMethod(null)
    }
  }, [shouldClearPreferred])

  const refreshReviewQuote = useCallback(
    async (cartId: string, options?: { showRefreshedNotice?: boolean }) => {
      const requestId = ++refreshRequestIdRef.current
      setRefreshError(null)
      setQuoteRevision(null)

      try {
        const result = await mutateRefreshPricing({
          cartId,
          fields: CHECKOUT_CART_FIELDS,
        })

        if (requestId !== refreshRequestIdRef.current) {
          return
        }

        if (!result.ok) {
          setQuoteRevision(null)
          setRefreshError(result.message || t("checkout.reviewStep.refreshFailed"))
          return
        }

        setQuoteRevision(result.quote_revision)
        setRefreshError(null)
        if (options?.showRefreshedNotice && result.price_changed) {
          setQuoteChangeNotice({
            title: t("checkout.reviewStep.priceChangedTitle"),
            message: t("checkout.reviewStep.pricesRefreshedNotice"),
            tone: "info",
          })
        }
      } catch (error) {
        if (requestId !== refreshRequestIdRef.current) {
          return
        }
        setQuoteRevision(null)
        setRefreshError(
          error instanceof Error && error.message
            ? error.message
            : t("checkout.reviewStep.refreshFailed"),
        )
      }
    },
    [mutateRefreshPricing, t],
  )

  useEffect(() => {
    const hasSelectedAddress = addresses.some(
      ({ id }) => id === selectedAddressId,
    )

    if (!hasSelectedAddress && addresses[0]?.id) {
      setSelectedAddressId(addresses[0].id)
    }
  }, [addresses, selectedAddressId])

  useEffect(() => {
    const timers = Object.entries(draftQuantities).map(([lineId, quantity]) =>
      window.setTimeout(() => {
        const line = items.find((item) => item.id === lineId)
        if (!line || line.quantity === quantity) {
          return
        }

        setQuoteRevision(null)
        setQuoteChangeNotice(null)
        setPaymentError(null)
        setRefreshError(null)

        void mutateUpdateLine({ cartId: activeCart.id, lineId, quantity })
          .then(() => {
            const latestDrafts = { ...draftQuantitiesRef.current }
            if (latestDrafts[lineId] === quantity) {
              delete latestDrafts[lineId]
              setDraftQuantities(latestDrafts)
            }
            const stillHasDrafts = items.some(
              (item) =>
                item.id !== lineId &&
                latestDrafts[item.id] !== undefined &&
                latestDrafts[item.id] !== item.quantity,
            )
            if (!stillHasDrafts) {
              void refreshReviewQuote(activeCart.id)
            }
          })
          .catch((error: unknown) => {
            setRefreshError(
              error instanceof Error && error.message
                ? error.message
                : t("checkout.reviewStep.refreshFailed"),
            )
          })
      }, DEBOUNCE_MS),
    )

    return () => timers.forEach(window.clearTimeout)
  }, [activeCart.id, draftQuantities, items, mutateUpdateLine, refreshReviewQuote, t])

  const itemQuantities = useMemo(
    () =>
      Object.fromEntries(
        items.map((item) => [
          item.id,
          draftQuantities[item.id] ?? item.quantity,
        ]),
      ),
    [draftQuantities, items],
  )

  const continueToReview = async () => {
    if (!selectedAddress) return

    const sessionEpoch = getSessionCacheEpoch(queryClient)
    setAddressLoading(true)
    setAddressError(null)

    const result = await applyCheckoutAddress(
      activeCart.id,
      selectedAddress,
      activeCustomer.email,
    )

    if (!isCurrentSessionCacheEpoch(queryClient, sessionEpoch)) {
      return
    }

    if (result.error) {
      setAddressLoading(false)
      setAddressError(result.error)
      return
    }

    try {
      const addressCart = await retrieveCheckoutCart(activeCart.id)
      if (!isCurrentSessionCacheEpoch(queryClient, sessionEpoch)) {
        return
      }
      if (!addressCart) {
        throw new Error(t("checkout.missingCart"))
      }

      const preparedCart = addressCart.completed_at
        ? addressCart
        : await ensureFreeShippingMethod(
            activeCart.id,
            {
              shippingAddressRequired: t("checkout.shippingAddressRequired"),
              shippingOptionsUnavailable: t("checkout.shippingOptionsUnavailable"),
              freeShippingMethodNotFound: t("checkout.freeShippingMethodNotFound"),
              shippingPreparationFailed: t("checkout.shippingPreparationFailed"),
            },
            addressCart,
          )

      if (!isCurrentSessionCacheEpoch(queryClient, sessionEpoch)) {
        return
      }

      if (!preparedCart.completed_at && !preparedCart.shipping_methods?.length) {
        throw new Error(t("checkout.cartNotReadyForPayment"))
      }

      queryClient.setQueryData(queryKeys.carts.current, preparedCart)
      setAddressLoading(false)
      setQuoteRevision(null)
      setQuoteChangeNotice(null)
      setPaymentError(null)
      setRefreshError(null)
      setStep("review")
      void refreshReviewQuote(preparedCart.id, { showRefreshedNotice: true })
    } catch (error) {
      setAddressLoading(false)
      setAddressError(
        error instanceof Error && error.message
          ? error.message
          : t("checkout.shippingPreparationFailed"),
      )
    }
  }

  const handleQuantityChange = (lineId: string, quantity: number) => {
    if (quantity < 1) return
    setQuoteRevision(null)
    setQuoteChangeNotice(null)
    setPaymentError(null)
    setRefreshError(null)
    setDraftQuantities((current) => ({ ...current, [lineId]: quantity }))
  }

  const handleDeleteLine = (lineId: string) => {
    const remainingCount = items.filter((item) => item.id !== lineId).length
    setQuoteRevision(null)
    setQuoteChangeNotice(null)
    setPaymentError(null)
    setRefreshError(null)
    setDraftQuantities((current) => {
      if (!(lineId in current)) return current
      const next = { ...current }
      delete next[lineId]
      return next
    })
    void mutateDeleteLine({ cartId: activeCart.id, lineId })
      .then(() => {
        if (remainingCount > 0) {
          void refreshReviewQuote(activeCart.id)
        }
      })
      .catch((error: unknown) => {
        setRefreshError(
          error instanceof Error && error.message
            ? error.message
            : t("checkout.reviewStep.refreshFailed"),
        )
      })
  }

  type PaymentMutationOutcome =
    | { kind: "redirect"; url: string }
    | {
        kind: "quote_changed"
        conflict: CartQuoteConflictPayload
        submittedTotal: number | null
      }
    | {
        kind: "amount_out_of_range"
        message: string
      }

  const paymentMutation = useMutation<
    PaymentMutationOutcome,
    Error,
    void,
    { sessionEpoch: number }
  >({
    mutationFn: async () => {
      if (!activeCart?.id) {
        throw new Error(t("checkout.missingCart"))
      }

      if (!items.length) {
        throw new Error(t("checkout.emptyCart"))
      }

      if (!selectedAddress) {
        throw new Error(t("checkout.missingAddress"))
      }

      if (!quoteRevision) {
        throw new Error(t("checkout.reviewStep.refreshFailed"))
      }

      const submittedRevision = quoteRevision
      const submittedTotal = typeof activeCart.total === "number" ? activeCart.total : null

      const addressCart = await retrieveCheckoutCart(activeCart.id)

      if (!addressCart) {
        throw new Error(t("checkout.missingCart"))
      }

      const preparedCart = addressCart.completed_at ? addressCart : await ensureFreeShippingMethod(
        activeCart.id,
        {
          shippingAddressRequired: t("checkout.shippingAddressRequired"),
          shippingOptionsUnavailable: t("checkout.shippingOptionsUnavailable"),
          freeShippingMethodNotFound: t("checkout.freeShippingMethodNotFound"),
          shippingPreparationFailed: t("checkout.shippingPreparationFailed"),
        },
        addressCart,
      )

      if (!preparedCart.completed_at && !preparedCart.shipping_methods?.length) {
        throw new Error(t("checkout.cartNotReadyForPayment"))
      }

      if (selectedPaymentMethod === "wallet") {
        if (!isAuthenticated) {
          throw new Error(t("checkout.paymentMethod.authRequired"))
        }

        if (!preparedCart.completed_at) {
          if (walletBalanceError || typeof walletBalance !== "number") {
            throw new Error(t("checkout.paymentMethod.balanceUnavailable"))
          }
          if (typeof preparedCart.total !== "number" || preparedCart.total <= 0) {
            throw new Error(t("checkout.paymentMethod.payableUnavailable"))
          }
          if (walletBalance < preparedCart.total) {
            throw new Error(t("checkout.paymentMethod.insufficientBalance"))
          }
        }

        const walletActionResult = await completeWithStoreCredit.mutateAsync({
          cartId: preparedCart.id,
          quoteRevision: submittedRevision,
          fields: CHECKOUT_CART_FIELDS,
        })
        if (walletActionResult.status === "quote_changed") {
          return {
            kind: "quote_changed",
            conflict: walletActionResult.conflict,
            submittedTotal,
          }
        }

        const walletResult = walletActionResult.data
        if (walletResult.checkout_outcome) {
          const url = completedCheckoutUrl(walletResult.checkout_outcome)
          if (url) return { kind: "redirect", url }
          throw new Error(t(`paymentResult.${walletResult.checkout_outcome.status === "review" ? "review" : "pending"}Description`))
        }

        const orderId = walletResult.order_id ?? walletResult.order?.id
        if (!walletResult.success || !orderId) {
          throw new Error(t("checkout.paymentMethod.walletFailed"))
        }
        return { kind: "redirect", url: walletResultUrl(orderId) }
      }

      if (selectedPaymentMethod === "sep") {
        if (!sepEligibility.eligible) {
          const bounds = sepEligibility.bounds
          if (
            bounds &&
            (sepEligibility.reason === "below_min" ||
              sepEligibility.reason === "above_max")
          ) {
            throw new Error(
              t("checkout.paymentMethod.sepOutOfRangeInline", {
                min: convertToLocale({
                  amount: bounds.minAmount,
                  currency_code: currencyCode,
                }),
                max: convertToLocale({
                  amount: bounds.maxAmount,
                  currency_code: currencyCode,
                }),
              }),
            )
          }
          throw new Error(t("checkout.paymentMethod.sepBoundsUnavailable"))
        }
        const result = await initiateSepCheckout(
          preparedCart.id,
          submittedRevision,
          CHECKOUT_CART_FIELDS,
        )
        if (result.status === "quote_changed") {
          return {
            kind: "quote_changed",
            conflict: result.conflict,
            submittedTotal,
          }
        }
        if (result.status === "amount_out_of_range") {
          const bounds = sepEligibility.bounds
          return {
            kind: "amount_out_of_range",
            message: bounds
              ? t("checkout.paymentMethod.sepOutOfRangeInline", {
                  min: convertToLocale({
                    amount: bounds.minAmount,
                    currency_code: currencyCode,
                  }),
                  max: convertToLocale({
                    amount: bounds.maxAmount,
                    currency_code: currencyCode,
                  }),
                })
              : result.message,
          }
        }
        if (result.checkout_outcome) {
          const url = completedCheckoutUrl(result.checkout_outcome)
          if (url) return { kind: "redirect", url }
          throw new Error(t(`paymentResult.${result.checkout_outcome.status === "review" ? "review" : "pending"}Description`))
        }
        if (result.status === "ready" && result.payment_url) {
          return { kind: "redirect", url: result.payment_url }
        }
        if (result.result_id) {
          return { kind: "redirect", url: paymentResultUrl(result.result_id) }
        }
        throw new Error(t("checkout.paymentSessionCreateFailed"))
      }

      if (!onlinePaymentEnabled) {
        throw new Error(t("checkout.paymentMethod.onlineUnavailable"))
      }

      const payableCart = preparedCart

      const paymentCollection = await ensurePaymentCollection(
        payableCart.id,
        {
          paymentCollectionCreateFailed: t(
            "checkout.paymentCollectionCreateFailed",
          ),
        },
        payableCart,
      )

      try {
        const sessionResult = await initiateJibimoCheckoutSession(
          paymentCollection.id,
          payableCart.id,
          submittedRevision,
        )

        if (sessionResult.status === "quote_changed") {
          return {
            kind: "quote_changed",
            conflict: sessionResult.conflict,
            submittedTotal,
          }
        }

        return { kind: "redirect", url: sessionResult.payment_url }
      } catch {
        throw new Error(t("checkout.paymentSessionCreateFailed"))
      }
    },
    onMutate: () => {
      setPaymentError(null)
      setQuoteChangeNotice(null)
      return { sessionEpoch: getSessionCacheEpoch(queryClient) }
    },
    onSuccess: async (outcome, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      if (outcome.kind === "amount_out_of_range") {
        setSelectedPaymentMethod((current) =>
          current === "sep" ? null : current,
        )
        setPaymentError(outcome.message)
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.carts.current }),
          queryClient.invalidateQueries({
            queryKey: queryKeys.paymentProviders.list(
              activeCart.region_id ?? "",
            ),
          }),
        ])
        return
      }

      if (outcome.kind === "quote_changed") {
        await queryClient.cancelQueries({ queryKey: queryKeys.carts.current })
        if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
          return
        }
        queryClient.setQueryData(queryKeys.carts.current, outcome.conflict.cart)
        setQuoteRevision(outcome.conflict.quote_revision)
        setRefreshError(null)

        const previousAmount =
          typeof outcome.submittedTotal === "number"
            ? outcome.submittedTotal
            : outcome.conflict.previous_total
        const currentAmount = outcome.conflict.current_total
        const formattedCurrent = convertToLocale({
          amount: currentAmount,
          currency_code: outcome.conflict.currency_code,
        })

        setQuoteChangeNotice({
          title: t("checkout.reviewStep.priceChangedTitle"),
          message:
            previousAmount !== currentAmount
              ? t("checkout.reviewStep.priceChangedAmount", {
                  previousAmount: convertToLocale({
                    amount: previousAmount,
                    currency_code: outcome.conflict.currency_code,
                  }),
                  currentAmount: formattedCurrent,
                })
              : t("checkout.reviewStep.priceChangedSameTotal", {
                  currentAmount: formattedCurrent,
                }),
          tone: "warning",
        })
        return
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
      ])

      if (outcome.url) {
        window.location.href = outcome.url
        return
      }

      window.location.href = "/account/orders"
    },
    onError: (error) => {
      setPaymentError(
        error instanceof Error && error.message
          ? error.message
          : t("checkout.unknownCheckoutError"),
      )
    },
  })

  const handlePaymentMethodChange = (method: CheckoutPaymentMethod) => {
    if (method === "sep" && !sepEligibility.eligible) {
      return
    }
    if (method === preferredPaymentMethod) {
      return
    }

    setPaymentError(null)
    setSelectedPaymentMethod(method)
  }

  const handlePayment = () => {
    if (paymentMutation.isPending || !canPay) return
    paymentMutation.mutate()
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <section className="min-w-0 space-y-5 rounded-[2rem] border border-slate-200 bg-white p-4 shadow-lg shadow-slate-950/5 md:p-6">
        <ol
          className="grid grid-cols-2 gap-2 md:gap-3"
          aria-label={t("checkout.steps.label")}
        >
          {(["address", "review"] as const).map((stepName, index) => (
            <li
              key={stepName}
              className={`min-w-0 rounded-2xl border p-3 md:p-4 ${
                step === stepName
                  ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-slate-50 text-slate-500"
              }`}
            >
              <span className="text-xs font-bold">
                {t("checkout.steps.step", { count: index + 1 })}
              </span>
              <p className="mt-1 break-words text-sm font-black md:text-base">
                {t(`checkout.steps.${stepName}`)}
              </p>
            </li>
          ))}
        </ol>

        {step === "address" ? (
          <CheckoutAddressStep
            addresses={addresses}
            selectedAddress={selectedAddress}
            selectedAddressId={selectedAddressId}
            region={region ?? undefined}
            addressError={addressError}
            addressLoading={addressLoading}
            onSelectAddress={setSelectedAddressId}
            onContinue={continueToReview}
          />
        ) : (
          <CheckoutReviewStep
            items={items}
            currencyCode={currencyCode}
            itemQuantities={itemQuantities}
            canPay={canPay}
            paymentError={paymentError}
            refreshError={refreshError}
            isRefreshingQuote={isRefreshingQuote}
            hasPendingEdits={hasPendingEdits}
            hasSelectableMethod={availableMethods.length > 0}
            quoteChangeNotice={quoteChangeNotice}
            isPlacingOrder={paymentMutation.isPending}
            placingOrderText={
              selectedPaymentMethod === "wallet"
                ? t("checkout.paymentMethod.walletSubmitting")
                : t("checkout.preparingPayment")
            }
            isUpdatingLine={
              isUpdatingLine || completeWithStoreCredit.isPending
            }
            isDeletingLine={isDeletingLine}
            paymentMethodSelector={
              <PaymentMethodSelector
                selectedMethod={selectedPaymentMethod}
                onMethodChange={handlePaymentMethodChange}
                isAuthenticated={isAuthenticated}
                walletBalance={walletBalance}
                isWalletBalanceLoading={isWalletBalanceLoading}
                walletBalanceError={walletBalanceError}
                payableAmount={payableAmount}
                currencyCode={currencyCode}
                onlinePaymentEnabled={onlinePaymentEnabled}
                sepEligibility={sepEligibility}
              />
            }
            onBack={() => setStep("address")}
            onRetryRefresh={() => {
              void refreshReviewQuote(activeCart.id)
            }}
            onQuantityChange={handleQuantityChange}
            onDeleteLine={handleDeleteLine}
            onPayment={handlePayment}
          />
        )}
      </section>

      <aside className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-lg shadow-slate-950/5 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
        <div className="mb-4 flex items-center gap-2">
          <ShoppingBag className="size-5 text-emerald-700" />
          <h2 className="text-xl font-black text-slate-950">
            {t("cart.summary")}
          </h2>
        </div>
        <CartTotals totals={activeCart} hideShipping />
      </aside>
    </div>
  )
}
