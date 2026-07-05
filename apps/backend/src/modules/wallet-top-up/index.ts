import { Module } from "@medusajs/framework/utils"

import WalletTopUpService from "./service"

export const WALLET_TOP_UP_MODULE = "walletTopUp"

export default Module(WALLET_TOP_UP_MODULE, {
  service: WalletTopUpService,
})
