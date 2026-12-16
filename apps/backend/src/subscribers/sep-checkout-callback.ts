import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { checkoutAdmissions } from "../workflows/cart/admission"
import { reconcileFixtureSep } from "../workflows/cart/reconcile-fixture-sep"
import { reconcileLiveSep } from "../workflows/cart/reconcile-live-sep"

export default async function handleSepCallback({ event, container }: SubscriberArgs<{ id: string; fixture: boolean }>) {
  const { id, fixture } = event.data
  const attempt = await checkoutAdmissions(container).retrieveCheckoutAdmission(id)
  if (attempt.status !== "reserved") return
  const reconcile = fixture ? reconcileFixtureSep : reconcileLiveSep
  await reconcile(container, id, new Date())
}

export const config: SubscriberConfig = { event: "sep.checkout.callback-received" }
