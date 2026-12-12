import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

// Lock ordering: always acquire attempt or issuance lock before the
// customer/currency wallet-settlement lock. Never hold wallet-settlement
// while performing gateway network calls.
export function withCustomerWallet<T>(
  container: MedusaContainer,
  customerId: string,
  currencyCode: string,
  operation: () => Promise<T>,
) {
  return container.resolve(Modules.LOCKING).execute(
    `wallet-settlement:${customerId}:${currencyCode.toLowerCase()}`, operation, { timeout: 30 },
  )
}

export function withCustomerWalletTopUpIssuance<T>(
  container: MedusaContainer,
  customerId: string,
  operation: () => Promise<T>,
) {
  return container.resolve(Modules.LOCKING).execute(
    `wallet-top-up-sep-issuance:${customerId}`, operation, { timeout: 30 },
  )
}

export function withWalletTopUpAttempt<T>(
  container: MedusaContainer,
  topUpId: string,
  operation: () => Promise<T>,
) {
  return container.resolve(Modules.LOCKING).execute(
    `wallet-top-up-attempt:${topUpId}`, operation, { timeout: 30 },
  )
}
