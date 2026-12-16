import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import type CheckoutAdmissionService from "../modules/checkout-admission/service"
import { CHECKOUT_ADMISSION_MODULE } from "../modules/checkout-admission"
import { WALLET_TOP_UP_MODULE } from "../modules/wallet-top-up"
import type WalletTopUpService from "../modules/wallet-top-up/service"

type Claim = Parameters<CheckoutAdmissionService["claimSepTransaction"]>[0] & {
  payable_link: string
}

export async function claimSepPayableLink(container: MedusaContainer, input: Claim) {
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  // Older rows can already own a payable link without a hashed database claim.
  const [checkout, wallet] = await Promise.all([
    admissions.listCheckoutAdmissions({
      method: "sep", gateway_link: input.payable_link,
      ...(input.purpose === "checkout" ? { id: { $ne: input.attempt_id } } : {}),
    }, { take: 1 }),
    topUps.listWalletTopUps({
      gateway: "sep", gateway_link: input.payable_link,
      ...(input.purpose === "wallet_top_up" ? { id: { $ne: input.attempt_id } } : {}),
    }, { take: 1 }),
  ])
  if (checkout.length || wallet.length) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "SEP payable link ownership conflict")
  }
  return admissions.claimSepTransaction(input)
}
