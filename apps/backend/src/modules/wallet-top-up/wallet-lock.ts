import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

// Acquire after an attempt or order settlement lock. Cart admission commits
// before wallet checkout acquires this lock and enters the core cart workflow.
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
