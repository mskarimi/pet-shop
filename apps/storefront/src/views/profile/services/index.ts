"use server"

import { updateCustomer } from "@lib/data/customer"
import type { HttpTypes } from "@medusajs/types"

import type { ProfileFormValues, UpdateProfileActionResult } from "../types"

export async function updateProfile(
  values: ProfileFormValues,
): Promise<UpdateProfileActionResult> {
  const payload: HttpTypes.StoreUpdateCustomer = {
    first_name: values.first_name.trim(),
    last_name: values.last_name.trim(),
  }

  try {
    const customer = await updateCustomer(payload)

    return { customer }
  } catch (error) {
    return {
      error: {
        message: error instanceof Error ? error.message : undefined,
      },
    }
  }
}
