"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ShoppingBag } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import type { CartQuoteConflictPayload } from "@lib/api/services/carts"
import { refreshCartPricing } from "@lib/data/cart"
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
  useCheckoutCartQuery,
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
import { isCurrentSessionCacheEpoch } from "@queries/session-cache"
import { useSessionCacheEpoch } from "@queries/use-session-epoch"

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
import { validateCheckoutQuote, type CheckoutQuote } from "../utils/line-item-pricing"
import { resolveCheckoutQuoteConflict } from "../utils/quote-conflict"
import { saveCheckoutQuantityEdits, type QuantityDrafts } from "../utils/quantity-edits"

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
  const { data: hydratedCart } = useCheckoutCartQuery(CHECKOUT_CART_FIELDS)
  const { data: hydratedCustomer } = useCustomerQuery()
  const { data: region } = useIranRegionQuery()
  const queryClient = useQueryClient()
  const sessionEpoch = useSessionCacheEpoch()
  const updateLine = useUpdateCartLineItemMutation()
  const deleteLine = useDeleteCartLineItemMutation()
  const refreshPricing = useRefreshCartPricingMutation()
  const { mutateAsync: mutateUpdateLine, isPending: isUpdatingLine } = updateLine
  const { mutateAsync: mutateDeleteLine } = deleteLine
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
  const [acceptedQuote, setAcceptedQuote] = useState<
    (CheckoutQuote & { sessionEpoch: number }) | null
  >(null)
  const [quoteChangeNotice, setQuoteChangeNotice] = useState<{
    title: string
    message: string
    tone: "warning" | "info"
  } | null>(null)
  const [preferredPaymentMethod, setSelectedPaymentMethod] =
    useState<CheckoutPaymentMethod | null>(null)
  const [draftQuantities, setDraftQuantities] = useState<QuantityDrafts>({})
  const [isSavingQuantities, setIsSavingQuantities] = useState(false)
  const [removingLineId, setRemovingLineId] = useState<string | null>(null)
  const removingLineRef = useRef<string | null>(null)
  const [removedLineIds, setRemovedLineIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const removedLinesRef = useRef(removedLineIds)
  const savingQuantitiesRef = useRef(false)
  const refreshRequestIdRef = useRef(0)
  const reviewVisitRef = useRef(0)
  const draftQuantitiesRef = useRef(draftQuantities)
  const replaceDraftQuantities = useCallback((drafts: QuantityDrafts) => {
    draftQuantitiesRef.current = drafts
    setDraftQuantities(drafts)
  }, [])

  const currentCart = hydratedCart ?? cart
  const quote =
    acceptedQuote?.sessionEpoch === sessionEpoch &&
    acceptedQuote.cart.id === currentCart.id
      ? acceptedQuote
      : null
  // Cart queries can update independently of checkout pricing. Display the
  // accepted snapshot for as long as its revision can be submitted.
  const activeCart = quote?.cart ?? currentCart
  const quoteRevision = quote?.quoteRevision ?? null
  const activeCustomer = hydratedCustomer ?? customer
  const addresses = useMemo(
    () => activeCustomer.addresses ?? [],
    [activeCustomer.addresses],
  )
  const selectedAddress = addresses.find(({ id }) => id === selectedAddressId)
  const currencyCode = activeCart.currency_code ?? "irr"
  const items = useMemo(
    () => (activeCart.items ?? []).filter(({ id }) => !removedLineIds.has(id)),
    [activeCart.items, removedLineIds],
  )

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
    Object.keys(draftQuantities).length > 0 ||
    isSavingQuantities ||
    isUpdatingLine ||
    removingLineId !== null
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
    isQuoteAvailable &&
    !completeWithStoreCredit.isPending &&
    selectedPaymentMethod !== null

  useEffect(() => {
    if (shouldClearPreferred) {
      setSelectedPaymentMethod(null)
    }
  }, [shouldClearPreferred])

  const invalidateQuote = useCallback(() => {
    refreshRequestIdRef.current += 1
    setAcceptedQuote(null)
  }, [])

  useLayoutEffect(() => {
    return () => {
      refreshRequestIdRef.current += 1
    }
  }, [])

  useLayoutEffect(() => {
    return () => {
      reviewVisitRef.current += 1
    }
  }, [step])

  const refreshReviewQuote = useCallback(
    async (cartId: string, options?: { showRefreshedNotice?: boolean }) => {
      if (
        removingLineRef.current ||
        Object.keys(draftQuantitiesRef.current).length ||
        !isCurrentSessionCacheEpoch(queryClient, sessionEpoch)
      ) return

      const requestId = ++refreshRequestIdRef.current
      const isCurrentRequest = () => requestId === refreshRequestIdRef.current
      const isCurrent = () =>
        isCurrentRequest() && isCurrentSessionCacheEpoch(queryClient, sessionEpoch)
      setRefreshError(null)
      setAcceptedQuote(null)

      const checkoutQuoteScope = { cartId, removedLineIds: removedLinesRef.current }
      try {
        const result = await mutateRefreshPricing({
          cartId,
          fields: CHECKOUT_CART_FIELDS,
          checkoutQuoteScope,
          isCurrentRequest: isCurrent,
        })

        if (!isCurrent()) {
          return
        }

        const snapshot = result.ok ? validateCheckoutQuote(result, checkoutQuoteScope) : null
        if (!snapshot) {
          setRefreshError(t("checkout.reviewStep.refreshFailed"))
          return
        }

        setAcceptedQuote({ ...snapshot, sessionEpoch })
        setRefreshError(null)
        if (options?.showRefreshedNotice && result.ok && result.price_changed) {
          setQuoteChangeNotice({
            title: t("checkout.reviewStep.priceChangedTitle"),
            message: t("checkout.reviewStep.pricesRefreshedNotice"),
            tone: "info",
          })
        }
      } catch {
        if (isCurrent()) setRefreshError(t("checkout.reviewStep.refreshFailed"))
      }
    },
    [mutateRefreshPricing, queryClient, sessionEpoch, t],
  )

  useEffect(() => {
    const hasSelectedAddress = addresses.some(
      ({ id }) => id === selectedAddressId,
    )

    if (!hasSelectedAddress && addresses[0]?.id) {
      setSelectedAddressId(addresses[0].id)
    }
  }, [addresses, selectedAddressId])

  const saveDraftQuantities = useCallback(async () => {
    const visit = reviewVisitRef.current
    const isCurrentReview = () =>
      visit === reviewVisitRef.current &&
      isCurrentSessionCacheEpoch(queryClient, sessionEpoch)

    if (savingQuantitiesRef.current || removingLineRef.current || !isCurrentReview()) return

    savingQuantitiesRef.current = true
    setIsSavingQuantities(true)
    invalidateQuote()
    setRefreshError(null)
    let needsRefresh = false
    try {
      const result = await saveCheckoutQuantityEdits({
        getDrafts: () => draftQuantitiesRef.current,
        isCurrent: isCurrentReview,
        canSaveLine: (lineId) =>
          removingLineRef.current !== lineId && !removedLinesRef.current.has(lineId),
        save: (lineId, quantity) =>
          mutateUpdateLine({ cartId: activeCart.id, lineId, quantity }),
        setDrafts: replaceDraftQuantities,
        refreshQuote: async () => {
          needsRefresh = true
        },
      })
      if (result === "failed" && isCurrentReview()) {
        setRefreshError(t("checkout.reviewStep.refreshFailed"))
      }
    } finally {
      savingQuantitiesRef.current = false
      setIsSavingQuantities(false)
    }

    // Release the save guard before refreshing. A removal can supersede an
    // in-flight quote and must be able to request its own.
    if (needsRefresh && isCurrentReview()) {
      await refreshReviewQuote(activeCart.id)
    }
  }, [
    activeCart.id, invalidateQuote, mutateUpdateLine, queryClient,
    refreshReviewQuote, replaceDraftQuantities, sessionEpoch, t,
  ])

  useEffect(() => {
    if (
      step !== "review" || refreshError || isSavingQuantities ||
      removingLineId || !Object.keys(draftQuantities).length
    ) return

    const timer = window.setTimeout(() => void saveDraftQuantities(), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [draftQuantities, removingLineId, isSavingQuantities, refreshError, saveDraftQuantities, step])

  const itemQuantities = useMemo(
    () =>
      Object.fromEntries(
        items.map((item) => [
          item.id,
          draftQuantities[item.id]?.quantity ?? item.quantity,
        ]),
      ),
    [draftQuantities, items],
  )

  const continueToReview = async () => {
    if (!selectedAddress) return

    const requestId = ++refreshRequestIdRef.current
    const isCurrent = () =>
      requestId === refreshRequestIdRef.current &&
      isCurrentSessionCacheEpoch(queryClient, sessionEpoch)

    setAddressLoading(true)
    setAddressError(null)

    const result = await applyCheckoutAddress(
      activeCart.id,
      selectedAddress,
      activeCustomer.email,
    )

    if (!isCurrent()) {
      return
    }

    if (result.error) {
      setAddressLoading(false)
      setAddressError(result.error)
      return
    }

    try {
      const addressCart = await retrieveCheckoutCart(activeCart.id)
      if (!isCurrent()) {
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

      if (!isCurrent()) {
        return
      }

      if (!preparedCart.completed_at && !preparedCart.shipping_methods?.length) {
        throw new Error(t("checkout.cartNotReadyForPayment"))
      }

      queryClient.setQueryData(queryKeys.carts.checkout, preparedCart)
      queryClient.setQueryData(queryKeys.carts.current, preparedCart)
      setAddressLoading(false)
      invalidateQuote()
      setQuoteChangeNotice(null)
      setPaymentError(null)
      setRefreshError(null)
      setStep("review")
      void refreshReviewQuote(preparedCart.id, { showRefreshedNotice: true })
    } catch (error) {
      if (!isCurrent()) return
      setAddressLoading(false)
      setAddressError(
        error instanceof Error && error.message
          ? error.message
          : t("checkout.shippingPreparationFailed"),
      )
    }
  }

  const handleQuantityChange = (lineId: string, quantity: number) => {
    if (
      quantity < 1 ||
      removingLineRef.current === lineId ||
      removedLinesRef.current.has(lineId) ||
      !items.some(({ id }) => id === lineId)
    ) return
    invalidateQuote()
    setQuoteChangeNotice(null)
    setPaymentError(null)
    setRefreshError(null)
    replaceDraftQuantities({ ...draftQuantitiesRef.current, [lineId]: { quantity } })
  }

  const handleDeleteLine = async (lineId: string) => {
    if (
      removingLineRef.current ||
      removedLinesRef.current.has(lineId) ||
      !items.some(({ id }) => id === lineId)
    ) return

    const visit = reviewVisitRef.current
    const isCurrentReview = () =>
      visit === reviewVisitRef.current &&
      isCurrentSessionCacheEpoch(queryClient, sessionEpoch)
    removingLineRef.current = lineId
    setRemovingLineId(lineId)
    invalidateQuote()
    setQuoteChangeNotice(null)
    setPaymentError(null)
    setRefreshError(null)

    try {
      await mutateDeleteLine({ cartId: activeCart.id, lineId })
      if (!isCurrentReview()) return

      const removed = new Set(removedLinesRef.current).add(lineId)
      removedLinesRef.current = removed
      setRemovedLineIds(removed)
      const next = { ...draftQuantitiesRef.current }
      delete next[lineId]
      replaceDraftQuantities(next)
    } catch (error) {
      if (isCurrentReview()) {
        setRefreshError(
          error instanceof Error && error.message
            ? error.message
            : t("checkout.reviewStep.refreshFailed"),
        )
      }
      return
    } finally {
      removingLineRef.current = null
      setRemovingLineId(null)
    }

    if (!savingQuantitiesRef.current && items.some(({ id }) => id !== lineId)) {
      void refreshReviewQuote(activeCart.id)
    }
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
    { isCurrent: () => boolean; sessionEpoch: number }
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
          if (
            sepEligibility.reason === "below_min" ||
            sepEligibility.reason === "above_max"
          ) {
            throw new Error(t("checkout.paymentMethod.sepOutOfRangeInline"))
          }
          throw new Error(t("checkout.paymentMethod.sepBoundsUnavailable"))
        }
        const result = await initiateSepCheckout(
          preparedCart.id,
          submittedRevision,
          CHECKOUT_CART_FIELDS,
        )
        if (result.status === "sep_issuance_failed") {
          throw new Error(t("paymentResult.sepIssuanceFailed"))
        }
        if (result.status === "sep_blocked") {
          throw new Error(
            result.waitSeconds === null
              ? t("paymentResult.sepRetryUnresolved")
              : t("paymentResult.sepRetryWait", { seconds: new Intl.NumberFormat("fa-IR").format(result.waitSeconds) }),
          )
        }
        if (result.status === "quote_changed") {
          return {
            kind: "quote_changed",
            conflict: result.conflict,
            submittedTotal,
          }
        }
        if (result.status === "amount_out_of_range") {
          return {
            kind: "amount_out_of_range",
            message: t("checkout.paymentMethod.sepOutOfRangeInline"),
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
      const requestId = refreshRequestIdRef.current
      return {
        sessionEpoch,
        isCurrent: () =>
          requestId === refreshRequestIdRef.current &&
          isCurrentSessionCacheEpoch(queryClient, sessionEpoch),
      }
    },
    onSuccess: async (outcome, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) return
      if (outcome.kind !== "redirect" && !context?.isCurrent()) return

      if (outcome.kind === "amount_out_of_range") {
        setSelectedPaymentMethod((current) =>
          current === "sep" ? null : current,
        )
        setPaymentError(outcome.message)
        const refresh = refreshReviewQuote(activeCart.id)
        await Promise.all([
          refresh,
          queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
          queryClient.invalidateQueries({
            queryKey: queryKeys.paymentProviders.list(
              activeCart.region_id ?? "",
            ),
          }),
        ])
        return
      }

      if (outcome.kind === "quote_changed") {
        invalidateQuote()
        setRefreshError(null)
        const requestId = refreshRequestIdRef.current
        const isCurrentRequest = () => requestId === refreshRequestIdRef.current
        const resolution = await resolveCheckoutQuoteConflict({
          queryClient,
          sessionEpoch,
          isCurrentRequest,
          checkoutQuoteScope: { cartId: activeCart.id, removedLineIds: removedLinesRef.current },
          conflict: outcome.conflict,
          submittedTotal: outcome.submittedTotal,
          refreshCheckoutQuote: () =>
            refreshCartPricing(activeCart.id, CHECKOUT_CART_FIELDS),
        })

        if (
          resolution.status === "discarded" ||
          !isCurrentRequest() ||
          !isCurrentSessionCacheEpoch(queryClient, sessionEpoch)
        ) {
          return
        }

        if (resolution.status === "retry_required") {
          setRefreshError(t("checkout.reviewStep.refreshFailed"))
          return
        }

        setAcceptedQuote({ ...resolution.quote, sessionEpoch })
        setRefreshError(null)

        const formattedCurrent = convertToLocale({
          amount: resolution.currentAmount,
          currency_code: resolution.currencyCode,
        })

        setQuoteChangeNotice({
          title: t("checkout.reviewStep.priceChangedTitle"),
          message:
            resolution.previousAmount !== resolution.currentAmount
              ? t("checkout.reviewStep.priceChangedAmount", {
                  previousAmount: convertToLocale({
                    amount: resolution.previousAmount,
                    currency_code: resolution.currencyCode,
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

      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) return

      if (outcome.url) {
        window.location.href = outcome.url
        return
      }

      window.location.href = "/account/orders"
    },
    onError: (error, _variables, context) => {
      if (!context?.isCurrent()) return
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
    if (
      paymentMutation.isPending ||
      !canPay ||
      removingLineRef.current ||
      Object.keys(draftQuantitiesRef.current).length ||
      !isCurrentSessionCacheEpoch(queryClient, sessionEpoch)
    ) return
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
            removingLineId={removingLineId}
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
            onBack={() => {
              if (removingLineRef.current) return
              invalidateQuote()
              setStep("address")
            }}
            onRetryRefresh={() => {
              if (Object.keys(draftQuantitiesRef.current).length) {
                void saveDraftQuantities()
              } else {
                void refreshReviewQuote(activeCart.id)
              }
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
