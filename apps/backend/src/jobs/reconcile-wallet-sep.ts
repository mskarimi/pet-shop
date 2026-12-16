import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { fixtureSepEnabled } from "../modules/payment-sep/fixture-gateway"
import { liveSepEnabled } from "../modules/payment-sep/jibimo-client"
import { WALLET_TOP_UP_MODULE } from "../modules/wallet-top-up"
import type WalletTopUpService from "../modules/wallet-top-up/service"
import { reconcileFixtureWalletSep, reconcileLiveWalletSep } from "../workflows/wallet/reconcile-sep-top-up"

export async function runWalletSepReconciliation(container: MedusaContainer, clock?: Date) {
  const fixture = fixtureSepEnabled()
  if (!fixture && !liveSepEnabled()) return

  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const reconcile = fixture ? reconcileFixtureWalletSep : reconcileLiveWalletSep
  const runQueue = async (
    issuanceStates: ("claiming" | "issued" | "verified" | "credited")[],
    extraFilters: Record<string, unknown> = {},
  ) => {
    const now = clock ?? new Date()
    const attempts = await topUps.listWalletTopUps(
      {
        gateway: "sep",
        gateway_expected_terminal: fixture ? null : { $ne: null },
        issuance_state: issuanceStates,
        next_check_at: { $lte: now },
        ...extraFilters,
      },
      { take: 10, order: { next_check_at: "ASC", id: "ASC" } },
    )

    for (const attempt of attempts) {
      try {
        await reconcile(container, attempt.id, clock ?? new Date())
      } catch {
        logger.warn(`Wallet SEP reconciliation failed for ${attempt.id}`)
      }
    }
  }

  await Promise.all([
    runQueue(["claiming", "issued", "verified"]),
    runQueue(["credited"], { link_closed_at: null }),
  ])
  if (!fixture) {
    const legacy = await topUps.listWalletTopUps({
      gateway: "sep", gateway_expected_terminal: { $ne: null }, issuance_state: "issued",
      active_unresolved: true, link_issued_at: null, next_check_at: null,
    }, { take: 10, order: { id: "ASC" } })
    for (const attempt of legacy) {
      try {
        await reconcile(container, attempt.id, clock ?? new Date())
      } catch {
        logger.warn(`Legacy wallet SEP reconciliation failed for ${attempt.id}`)
      }
    }
  }
}

export default async function reconcileWalletSepJob(container: MedusaContainer) {
  if (!fixtureSepEnabled()) await runWalletSepReconciliation(container)
}

export const config = { name: "reconcile-wallet-sep", schedule: "*/15 * * * * *" }
