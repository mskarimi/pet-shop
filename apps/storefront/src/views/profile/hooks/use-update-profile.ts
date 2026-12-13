"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import { queryKeys } from "@queries/keys"
import {
  getSessionCacheEpoch,
  isCurrentSessionCacheEpoch,
} from "@queries/session-cache"
import { updateProfile } from "../services"
import type { ProfileFormValues, UpdateProfileActionResult } from "../types"

const unwrapUpdateProfileResult = (result: UpdateProfileActionResult) => {
  if (result.error) {
    throw new Error(result.error.message)
  }

  return result.customer
}

export const useUpdateProfileMutation = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (values: ProfileFormValues) =>
      unwrapUpdateProfileResult(await updateProfile(values)),
    onMutate: () => ({ sessionEpoch: getSessionCacheEpoch(queryClient) }),
    onSuccess: async (customer, _variables, context) => {
      if (!isCurrentSessionCacheEpoch(queryClient, context?.sessionEpoch)) {
        return
      }

      queryClient.setQueryData(queryKeys.customers.me, customer)
      await queryClient.invalidateQueries({ queryKey: queryKeys.customers.me })
    },
  })
}
