"use client"

import { useEffect, useMemo, useState } from "react"
import { ShoppingBag } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"

import { useTranslate } from "@lib/i18n/client"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import CartTotals from "@modules/common/components/cart-totals"
import { useCustomerQuery } from "@queries/customers"
import {
  useCurrentCartQuery,
  useDeleteCartLineItemMutation,
  useUpdateCartLineItemMutation,
} from "@queries/cart"
import { useIranRegionQuery } from "@queries/regions"

import { queryKeys } from "@queries/keys"

import {
  applyCheckoutAddress,
  ensureFreeShippingMethod,
  hasRequiredShippingAddress,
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

export function TwoStepCheckout({ cart, customer }: TwoStepCheckoutProps) {
  const { t } = useTranslate("common")
  const { data: hydratedCart } = useCurrentCartQuery()
  const { data: hydratedCustomer } = useCustomerQuery()
  const { data: region } = useIranRegionQuery()
  const queryClient = useQueryClient()
  const updateLine = useUpdateCartLineItemMutation()
  const deleteLine = useDeleteCartLineItemMutation()
  const [step, setStep] = useState<CheckoutStep>("address")
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    customer.addresses?.[0]?.id ?? "",
  )
  const [addressError, setAddressError] = useState<string | null>(null)
  const [addressLoading, setAddressLoading] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  const [selectedPaymentMethod, setSelectedPaymentMethod] =
    useState<CheckoutPaymentMethod>("online")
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
  const walletBalance: number | null = null
  const isWalletBalanceLoading = false
  const walletBalanceError = true
  const canUseWallet =
    isAuthenticated &&
    !isWalletBalanceLoading &&
    !walletBalanceError &&
    typeof walletBalance === "number" &&
    typeof payableAmount === "number" &&
    payableAmount > 0 &&
    walletBalance >= payableAmount

  const canPay = items.length > 0

  useEffect(() => {
    const hasSelectedAddress = addresses.some(
      ({ id }) => id === selectedAddressId,
    )

    if (!hasSelectedAddress && addresses[0]?.id) {
      setSelectedAddressId(addresses[0].id)
    }
  }, [addresses, selectedAddressId])

  useEffect(() => {
    if (!canUseWallet && selectedPaymentMethod === "wallet") {
      setSelectedPaymentMethod("online")
    }

    if (canUseWallet && selectedPaymentMethod === "online") {
      setSelectedPaymentMethod("wallet")
    }
  }, [canUseWallet, selectedPaymentMethod])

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
    if (result.error) {
      setAddressLoading(false)
      setAddressError(result.error)
      return
    }

    await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
    const updatedCart = await retrieveCheckoutCart(activeCart.id)
    queryClient.setQueryData(queryKeys.carts.current, updatedCart)
    setAddressLoading(false)

    if (!hasRequiredShippingAddress(updatedCart)) {
      setAddressError(t("checkout.shippingAddressRequired"))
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

      if (typeof payableAmount !== "number" || payableAmount <= 0) {
        throw new Error(t("checkout.paymentMethod.payableUnavailable"))
      }

      const addressResult = await applyCheckoutAddress(
        activeCart.id,
        selectedAddress,
        activeCustomer.email,
      )

      if (addressResult.error) {
        throw new Error(t("checkout.addressUpdateFailed"))
      }

      const addressCart = await retrieveCheckoutCart(activeCart.id)

      if (!addressCart) {
        throw new Error(t("checkout.missingCart"))
      }

      const shippingReadyCart = await ensureFreeShippingMethod(
        activeCart.id,
        {
          shippingAddressRequired: t("checkout.shippingAddressRequired"),
          shippingOptionsUnavailable: t("checkout.shippingOptionsUnavailable"),
          freeShippingMethodNotFound: t("checkout.freeShippingMethodNotFound"),
          shippingPreparationFailed: t("checkout.shippingPreparationFailed"),
        },
        addressCart,
      )

      const preparedCart =
        (await retrieveCheckoutCart(shippingReadyCart.id)) ?? shippingReadyCart

      if (!preparedCart.shipping_methods?.length) {
        throw new Error(t("checkout.cartNotReadyForPayment"))
      }

      if (selectedPaymentMethod === "wallet") {
        throw new Error(t("checkout.paymentMethod.walletUnsupported"))
      }

      const paymentCollection = await ensurePaymentCollection(
        preparedCart.id,
        {
          paymentCollectionCreateFailed: t(
            "checkout.paymentCollectionCreateFailed",
          ),
        },
        preparedCart,
      )

      try {
        const paymentResponse = await initiateCheckoutPaymentSession(
          paymentCollection.id,
          {
            provider_id: "pp_jibimo_jibimo",
            data: { cart_id: preparedCart.id },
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.carts.all })
      window.location.href = paymentUrl
    },
    onError: (error) => {
      setPaymentError(
        error instanceof Error && error.message
          ? error.message
          : t("checkout.unknownCheckoutError"),
      )
    },
  })

  const handlePayment = () => {
    if (paymentMutation.isPending) return
    paymentMutation.mutate()
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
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
            placingOrderText={t("checkout.preparingPayment")}
            isUpdatingLine={updateLine.isPending}
            isDeletingLine={deleteLine.isPending}
            paymentMethodSelector={
              <PaymentMethodSelector
                selectedMethod={selectedPaymentMethod}
                onMethodChange={setSelectedPaymentMethod}
                isAuthenticated={isAuthenticated}
                walletBalance={walletBalance}
                isWalletBalanceLoading={isWalletBalanceLoading}
                walletBalanceError={walletBalanceError}
                payableAmount={payableAmount}
                currencyCode={currencyCode}
              />
            }
            onBack={() => setStep("address")}
            onQuantityChange={handleQuantityChange}
            onDeleteLine={(lineId) => deleteLine.mutate(lineId)}
            onPayment={handlePayment}
          />
        )}
      </section>

      <aside className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-lg shadow-slate-950/5 xl:sticky xl:top-24">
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
