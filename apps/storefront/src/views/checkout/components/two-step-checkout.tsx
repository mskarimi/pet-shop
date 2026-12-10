"use client"

import { useEffect, useMemo, useState } from "react"
import { ShoppingBag } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import type { CompletedCheckoutOutcome } from "@lib/api/services/payment"
import { initiateSepCheckout } from "@lib/data/payment"
import { usePaymentProvidersQuery } from "@queries/payment"
import { useTranslate } from "@lib/i18n/client"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import CartTotals from "@modules/common/components/cart-totals"
import { useCustomerQuery } from "@queries/customers"
import {
  useCurrentCartQuery,
  useDeleteCartLineItemMutation,
  useUpdateCartLineItemMutation,
} from "@queries/cart"
import {
  useCompleteCartWithStoreCreditMutation,
  useCustomerWalletQuery,
} from "@queries/wallet"
import { useIranRegionQuery } from "@queries/regions"

import { queryKeys } from "@queries/keys"

import {
  applyCheckoutAddress,
  ensureFreeShippingMethod,
  ensurePaymentCollection,
  initiateCheckoutPaymentSession,
  retrieveCheckoutCart,
} from "../services"
import { CheckoutAddressStep } from "./checkout-address-step"
import { CheckoutReviewStep } from "./checkout-review-step"
import {
  CheckoutPaymentMethod,
  PaymentMethodSelector,
} from "./payment-method-selector"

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
  const walletQuery = useCustomerWalletQuery()
  const completeWithStoreCredit = useCompleteCartWithStoreCreditMutation()
  const [step, setStep] = useState<CheckoutStep>("address")
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    customer.addresses?.[0]?.id ?? "",
  )
  const [addressError, setAddressError] = useState<string | null>(null)
  const [addressLoading, setAddressLoading] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  const [preferredPaymentMethod, setSelectedPaymentMethod] =
    useState<CheckoutPaymentMethod | null>(null)
  const [draftQuantities, setDraftQuantities] = useState<
    Record<string, number>
  >({})

  const activeCart = hydratedCart ?? cart
  const activeCustomer = hydratedCustomer ?? customer
  const addresses = activeCustomer.addresses ?? []
  const selectedAddress = addresses.find(({ id }) => id === selectedAddressId)
  const currencyCode = activeCart.currency_code ?? "irr"
  const items = activeCart.items ?? []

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
  const sepAvailable = providers.data?.payment_providers.some(({ id }) => id === "pp_sep_sep") ?? false
  const onlinePaymentEnabled = process.env.NODE_ENV === "development" &&
    (process.env.NEXT_PUBLIC_PAYMENT_PROVIDER_MODE ?? "mock") === "mock" &&
    Boolean(providers.data?.payment_providers.some(({ id }) => id === "pp_jibimo_jibimo"))
  const availableMethods = [
    ...(sepAvailable ? ["sep" as const] : []),
    ...(onlinePaymentEnabled ? ["online" as const] : []),
    ...(canUseWallet ? ["wallet" as const] : []),
  ]
  const selectedPaymentMethod = preferredPaymentMethod && availableMethods.includes(preferredPaymentMethod)
    ? preferredPaymentMethod
    : availableMethods[0] ?? null
  const hasPendingEdits = items.some(({ id, quantity }) => draftQuantities[id] !== undefined && draftQuantities[id] !== quantity)
    || updateLine.isPending || deleteLine.isPending
  const canPay = items.length > 0 && !hasPendingEdits && !completeWithStoreCredit.isPending && selectedPaymentMethod !== null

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

        updateLine.mutate({ cartId: activeCart.id, lineId, quantity })
      }, DEBOUNCE_MS),
    )

    return () => timers.forEach(window.clearTimeout)
  }, [activeCart.id, draftQuantities, items, updateLine])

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

    setAddressLoading(true)
    setAddressError(null)

    const result = await applyCheckoutAddress(
      activeCart.id,
      selectedAddress,
      activeCustomer.email,
    )
    setAddressLoading(false)

    if (result.error) {
      setAddressError(result.error)
      return
    }

    setStep("review")
  }

  const handleQuantityChange = (lineId: string, quantity: number) => {
    if (quantity < 1) return
    setDraftQuantities((current) => ({ ...current, [lineId]: quantity }))
  }

  const paymentMutation = useMutation({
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

        const walletResult = await completeWithStoreCredit.mutateAsync(preparedCart.id)
        if (walletResult.checkout_outcome) {
          const url = completedCheckoutUrl(walletResult.checkout_outcome)
          if (url) return url
          throw new Error(t(`paymentResult.${walletResult.checkout_outcome.status === "review" ? "review" : "pending"}Description`))
        }

        const orderId = walletResult.order_id ?? walletResult.order?.id
        if (!walletResult.success || !orderId) {
          throw new Error(t("checkout.paymentMethod.walletFailed"))
        }
        return walletResultUrl(orderId)
      }

      if (selectedPaymentMethod === "sep") {
        const result = await initiateSepCheckout(preparedCart.id)
        if (result.checkout_outcome) {
          const url = completedCheckoutUrl(result.checkout_outcome)
          if (url) return url
          throw new Error(t(`paymentResult.${result.checkout_outcome.status === "review" ? "review" : "pending"}Description`))
        }
        if (result.status === "ready" && result.payment_url) return result.payment_url
        if (result.result_id) return paymentResultUrl(result.result_id)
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
        const paymentResponse = await initiateCheckoutPaymentSession(
          paymentCollection.id,
          {
            provider_id: "pp_jibimo_jibimo",
            data: { cart_id: payableCart.id },
          },
        )
        const paymentUrl =
          paymentResponse.payment_collection?.payment_sessions?.find(
            (session) => session.provider_id === "pp_jibimo_jibimo",
          )?.data?.payment_url

        if (typeof paymentUrl !== "string" || !paymentUrl) {
          throw new Error(t("checkout.paymentSessionCreateFailed"))
        }

        return paymentUrl
      } catch {
        throw new Error(t("checkout.paymentSessionCreateFailed"))
      }
    },
    onMutate: () => setPaymentError(null),
    onSuccess: async (paymentUrl) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.carts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.me }),
      ])

      if (paymentUrl) {
        window.location.href = paymentUrl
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
            isPlacingOrder={paymentMutation.isPending}
            placingOrderText={
              selectedPaymentMethod === "wallet"
                ? t("checkout.paymentMethod.walletSubmitting")
                : t("checkout.preparingPayment")
            }
            isUpdatingLine={
              updateLine.isPending || completeWithStoreCredit.isPending
            }
            isDeletingLine={deleteLine.isPending}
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
                sepAvailable={sepAvailable}
              />
            }
            onBack={() => setStep("address")}
            onQuantityChange={handleQuantityChange}
            onDeleteLine={(lineId) => deleteLine.mutate(lineId)}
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
