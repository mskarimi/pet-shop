import { useTranslate } from "@lib/i18n/client"

import type { AccountOrder } from "../../types"
import { DetailBox } from "./detail-box"
import { formatOrderAddress, getOrderShippingInfo } from "./utils"

type OrderSummarySectionProps = {
  order: AccountOrder
}

type DetailItem = {
  label: string
  value?: string
}

const renderDetailItems = (items: DetailItem[]) =>
  items
    .filter((item) => item.value && item.value.trim().length > 0)
    .map((item) => (
      <DetailBox key={item.label} label={item.label} value={item.value} />
    ))

export function OrderSummarySection({ order }: OrderSummarySectionProps) {
  const { t } = useTranslate("common")
  const shippingInfo = getOrderShippingInfo(order)
  // const contactInfo = getOrderContactInfo(order)
  const shippingItems = renderDetailItems([
    {
      label: t("orders.details.recipient"),
      value: shippingInfo.recipientName,
    },
    {
      label: t("orders.details.deliveryAddress"),
      value: formatOrderAddress(shippingInfo),
    },
    {
      label: t("orders.details.phone"),
      value: shippingInfo.phone,
    },
    {
      label: t("orders.details.postalCode"),
      value: shippingInfo.postalCode,
    },
  ])
  // const contactItems = renderDetailItems([
  //   {
  //     label: t("orders.details.customer"),
  //     value: contactInfo.customerName,
  //   },
  //   {
  //     label: t("orders.details.phone"),
  //     value: contactInfo.phone,
  //   },
  // ])

  return (
    <section aria-labelledby="order-details-summary-title">
      <h3
        id="order-details-summary-title"
        className="text-base font-black text-slate-950"
      >
        {t("orders.details.addressTitle")}
      </h3>
      {/*<div className="mt-3 grid gap-4 lg:grid-cols-2">*/}
      {shippingItems.length > 0 ? (
        <div>
          {/*<h4 className="text-sm font-black text-slate-800">*/}
          {/*  {t("orders.details.shippingInfoTitle")}*/}
          {/*</h4>*/}
          <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
            {shippingItems}
          </dl>
        </div>
      ) : null}
      {/*{contactItems.length > 0 ? (*/}
      {/*  <div>*/}
      {/*    <h4 className="text-sm font-black text-slate-800">*/}
      {/*      {t("orders.details.contactInfoTitle")}*/}
      {/*    </h4>*/}
      {/*    <dl className="mt-2 grid gap-3 text-sm">{contactItems}</dl>*/}
      {/*  </div>*/}
      {/*) : null}*/}
      {/*</div>*/}
    </section>
  )
}
