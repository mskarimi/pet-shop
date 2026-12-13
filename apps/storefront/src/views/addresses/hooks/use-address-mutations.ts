"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import { queryKeys } from "@queries/keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
} from "@queries/session-cache"

import { ADDRESS_FORM_INITIAL_STATE } from "../constants"
import { createAddress, deleteAddress, updateAddress } from "../services"
import type { AddressFormActionResult } from "../types"

const unwrapAddressResult = async (result: AddressFormActionResult) => {
  if (result.error) {
    throw new Error(result.error)
  }

  return result
}

const useSessionCustomerInvalidation = () => {
  const queryClient = useQueryClient()

  return {
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (
      _data: unknown,
      _variables: unknown,
      context?: { sessionEpoch: number },
    ) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.customers.me })
    },
  }
}

export const useCreateAddressMutation = () => {
  const sessionCallbacks = useSessionCustomerInvalidation()

  return useMutation({
    mutationFn: (formData: FormData) =>
      createAddress(ADDRESS_FORM_INITIAL_STATE, formData).then(
        unwrapAddressResult,
      ),
    ...sessionCallbacks,
  })
}

export const useUpdateAddressMutation = () => {
  const sessionCallbacks = useSessionCustomerInvalidation()

  return useMutation({
    mutationFn: (formData: FormData) =>
      updateAddress(ADDRESS_FORM_INITIAL_STATE, formData).then(
        unwrapAddressResult,
      ),
    ...sessionCallbacks,
  })
}

export const useDeleteAddressMutation = () => {
  const sessionCallbacks = useSessionCustomerInvalidation()

  return useMutation({
    mutationFn: (addressId: string) =>
      deleteAddress(addressId).then(unwrapAddressResult),
    ...sessionCallbacks,
  })
}
