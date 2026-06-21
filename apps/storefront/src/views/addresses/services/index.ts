"use server"

import {
  addCustomerAddress,
  deleteCustomerAddress,
  updateCustomerAddress,
} from "@lib/data/customer"

import type { AddressFormActionResult } from "../types"

export async function createAddress(
  currentState: AddressFormActionResult,
  formData: FormData,
): Promise<AddressFormActionResult> {
  return addCustomerAddress(
    currentState as unknown as Record<string, unknown>,
    formData,
  )
}

export async function updateAddress(
  currentState: AddressFormActionResult,
  formData: FormData,
): Promise<AddressFormActionResult> {
  return updateCustomerAddress(
    currentState as unknown as Record<string, unknown>,
    formData,
  )
}

export async function deleteAddress(
  addressId: string,
): Promise<AddressFormActionResult> {
  return deleteCustomerAddress(addressId)
}
