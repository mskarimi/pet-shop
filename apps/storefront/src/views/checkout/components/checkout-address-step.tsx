"use client"

import type { HttpTypes } from "@medusajs/types"

import { Button } from "@components/ui"
import { useTranslate } from "@lib/i18n/client"
import { AddAddressCard, AddressCard } from "@views/addresses/components"
import type { AddressRegion } from "@views/addresses/types"

type CheckoutAddressStepProps = {
  addresses: HttpTypes.StoreCustomerAddress[]
  selectedAddress?: HttpTypes.StoreCustomerAddress
  selectedAddressId: string
  region?: AddressRegion
  addressError: string | null
  addressLoading: boolean
  onSelectAddress: (addressId: string) => void
  onContinue: () => void
}

export function CheckoutAddressStep({
  addresses,
  selectedAddress,
  selectedAddressId,
  region,
  addressError,
  addressLoading,
  onSelectAddress,
  onContinue,
}: CheckoutAddressStepProps) {
  const { t } = useTranslate("common")

  return (
    <div className="space-y-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-0">
      <div>
        <h2 className="text-2xl font-black text-slate-950">
          {t("checkout.addressStep.title")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("checkout.addressStep.description")}
        </p>
      </div>

      {region ? (
        <div className="grid gap-3 md:grid-cols-2">
          <AddAddressCard region={region} />
          {addresses.length ? (
            addresses.map((address) => (
              <AddressCard
                key={address.id}
                address={address}
                region={region}
                label={
                  selectedAddressId === address.id
                    ? t("checkout.addressStep.selectedLabel")
                    : t("checkout.addressStep.selectLabel")
                }
                selected={selectedAddressId === address.id}
                selectable
                onSelect={() => onSelectAddress(address.id)}
              />
            ))
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm leading-6 text-slate-600">
              {t("checkout.addressStep.empty")}
            </div>
          )}
        </div>
      ) : (
        <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
          {t("common.loading")}
        </p>
      )}

      {addressError ? (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-600">
          {addressError}
        </p>
      ) : null}

      <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 bg-white/95 p-4 shadow-[0_-12px_30px_rgba(15,23,42,0.08)] backdrop-blur md:static md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none">
        <Button
          size="lg"
          className="w-full rounded-2xl bg-emerald-700 hover:bg-emerald-800"
          disabled={!selectedAddress || addressLoading}
          isLoading={addressLoading}
          onClick={onContinue}
          loadingContent={t('common.loading')}
        >
          {t("checkout.addressStep.reviewButton")}
        </Button>
      </div>
    </div>
  )
}
