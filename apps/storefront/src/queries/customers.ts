"use client"

import { useQuery } from "@tanstack/react-query"

import { queryKeys } from "./keys"
import { retrieveCustomer } from "@lib/data/customer"

export const useCustomerQuery = () =>
  useQuery({
    queryKey: queryKeys.customers.me,
    queryFn: retrieveCustomer,
  })
