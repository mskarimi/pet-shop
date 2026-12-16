import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { reconcileFixtureWalletSep, reconcileLiveWalletSep } from "../workflows/wallet/reconcile-sep-top-up"

export default async function handleSepCallback({ event, container }: SubscriberArgs<{ id: string; fixture: boolean }>) {
  const { id, fixture } = event.data
  const reconcile = fixture ? reconcileFixtureWalletSep : reconcileLiveWalletSep
  await reconcile(container, id, new Date())
}

export const config: SubscriberConfig = { event: "sep.wallet-top-up.callback-received" }
