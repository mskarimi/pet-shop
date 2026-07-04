import { queryOptions } from "@tanstack/react-query"

import { retrieveCustomerWallet } from "@lib/data/wallet"

import { queryKeys } from "./keys"

export const walletQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.wallet.me,
    queryFn: () => retrieveCustomerWallet(),
  })
