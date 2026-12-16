import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { fixtureSepEnabled } from "../modules/payment-sep/fixture-gateway"
import { liveSepEnabled } from "../modules/payment-sep/jibimo-client"
import { reconcileLiveSep } from "../workflows/cart/reconcile-live-sep"
import { checkoutAdmissions } from "../workflows/cart/admission"
import { reconcileFixtureSep } from "../workflows/cart/reconcile-fixture-sep"
import { transitionLegacyCheckoutOwnership } from "../workflows/cart/reconcile-sep"

export async function runSepReconciliation(container: MedusaContainer, clock?: Date) {
  const fixture = fixtureSepEnabled()
  if (!fixture && !liveSepEnabled()) return
  const admissions = checkoutAdmissions(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  await transitionLegacyCheckoutOwnership(container, clock ?? new Date())
  const reconcile = fixture ? reconcileFixtureSep : reconcileLiveSep
  const runQueue = async (status: ("reserved" | "verified" | "applied")[]) => {
    const now = clock ?? new Date()
    const attempts = await admissions.listCheckoutAdmissions({
      method: "sep", gateway_expected_terminal: fixture ? null : { $ne: null }, status, next_check_at: { $lte: now },
      ...(status[0] === "applied" ? { order_id: { $ne: null }, follow_up_due_at: { $lte: now }, gateway_transaction_id: { $ne: null } } : {}),
    }, { take: 10, order: { next_check_at: "ASC", id: "ASC" } })
    for (const attempt of attempts) {
      try {
        // Take the clock immediately before the claim so batch delay cannot
        // shorten the spacing between actual automatic call starts.
        await reconcile(container, attempt.id, clock ?? new Date())
      } catch {
        logger.warn(`SEP reconciliation failed for ${attempt.id}`)
      }
    }
  }
  await Promise.all([runQueue(["reserved", "verified"]), runQueue(["applied"])])
  if (!fixture) {
    const legacy = await admissions.listCheckoutAdmissions({
      method: "sep", gateway_expected_terminal: { $ne: null }, status: "reserved",
      gateway_request_started_at: { $ne: null }, link_issued_at: null, next_check_at: null,
    }, { take: 10, order: { id: "ASC" } })
    for (const attempt of legacy) {
      try {
        await reconcile(container, attempt.id, clock ?? new Date())
      } catch {
        logger.warn(`Legacy SEP reconciliation failed for ${attempt.id}`)
      }
    }
  }
}

export default async function reconcileSepJob(container: MedusaContainer) {
  // Fixture acceptance drives the same worker explicitly with an injected
  // clock so a wall-clock tick cannot claim a case before its test boundary.
  if (!fixtureSepEnabled()) await runSepReconciliation(container)
}

export const config = { name: "reconcile-sep", schedule: "*/15 * * * * *" }
