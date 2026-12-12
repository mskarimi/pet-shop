import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

// Lock ordering across workflows:
// - `sep-attempt:<attemptId>` (30s) -> `checkout-admission:<cartId>` (15s) | `order-settlement:<orderId>` (30s) | `wallet-settlement:<customerId>:<currency>` (30s)
// - `order-settlement:<orderId>` (30s) -> `wallet-settlement:<customerId>:<currency>` (30s)
// - `wallet-top-up-attempt:<topUpId>` (30s) -> `wallet-settlement:<customerId>:<currency>` (30s)
// - `wallet-top-up-sep-issuance:<customerId>` (30s) -> standalone (never wraps `wallet-settlement` or gateway calls)
// - `wallet-settlement:<customerId>:<currency>` (30s) -> leaf lock; never wraps other domain locks or gateway network calls.
export function withCustomerWallet<T>(
  container: MedusaContainer,
  customerId: string,
  currencyCode: string,
  operation: () => Promise<T>,
) {
  return container.resolve(Modules.LOCKING).execute(
    `wallet-settlement:${customerId}:${currencyCode.toLowerCase()}`,
    operation,
    { timeout: 30 },
  )
}

export function withCustomerWalletTopUpIssuance<T>(
  container: MedusaContainer,
  customerId: string,
  operation: () => Promise<T>,
) {
  return container.resolve(Modules.LOCKING).execute(
    `wallet-top-up-sep-issuance:${customerId}`,
    operation,
    { timeout: 30 },
  )
}

export function withWalletTopUpAttempt<T>(
  container: MedusaContainer,
  topUpId: string,
  operation: () => Promise<T>,
) {
  return container.resolve(Modules.LOCKING).execute(
    `wallet-top-up-attempt:${topUpId}`,
    operation,
    { timeout: 30 },
  )
}
