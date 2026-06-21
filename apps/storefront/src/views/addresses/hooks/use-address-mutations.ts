"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import { queryKeys } from "@queries/keys"

import { ADDRESS_FORM_INITIAL_STATE } from "../constants"
import { createAddress, deleteAddress, updateAddress } from "../services"
import type { AddressFormActionResult } from "../types"

const unwrapAddressResult = async (result: AddressFormActionResult) => {
  if (result.error) {
    throw new Error(result.error)
  }

  return result
}

const useInvalidateCustomerOnSuccess = () => {
  const queryClient = useQueryClient()

  return async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.customers.me })
  }
}

export const useCreateAddressMutation = () => {
  const invalidateCustomer = useInvalidateCustomerOnSuccess()

  return useMutation({
    mutationFn: (formData: FormData) =>
      createAddress(ADDRESS_FORM_INITIAL_STATE, formData).then(
        unwrapAddressResult,
      ),
    onSuccess: invalidateCustomer,
  })
}

export const useUpdateAddressMutation = () => {
  const invalidateCustomer = useInvalidateCustomerOnSuccess()

  return useMutation({
    mutationFn: (formData: FormData) =>
      updateAddress(ADDRESS_FORM_INITIAL_STATE, formData).then(
        unwrapAddressResult,
      ),
    onSuccess: invalidateCustomer,
  })
}

export const useDeleteAddressMutation = () => {
  const invalidateCustomer = useInvalidateCustomerOnSuccess()

  return useMutation({
    mutationFn: (addressId: string) =>
      deleteAddress(addressId).then(unwrapAddressResult),
    onSuccess: invalidateCustomer,
  })
}
