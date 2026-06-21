"use client"

import { useQuery } from "@tanstack/react-query"
import type { HttpTypes } from "@medusajs/types"

import { queryKeys } from "./keys"

type CustomerMeResponse = {
  customer: HttpTypes.StoreCustomer | null
}

const retrieveCustomerClient = async () => {
  const response = await fetch("/api/customers/me", {
    credentials: "include",
  })

  if (!response.ok) {
    throw new Error("Failed to retrieve customer")
  }

  const { customer } = (await response.json()) as CustomerMeResponse

  return customer
}

export const useCustomerQuery = () =>
  useQuery({
    queryKey: queryKeys.customers.me,
    queryFn: retrieveCustomerClient,
  })
