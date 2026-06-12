"use client"

import { useMutation } from "@tanstack/react-query"

import { requestAccountOtp, verifyAccountOtp } from "../services"

export const useRequestAccountOtpMutation = () =>
  useMutation({
    mutationFn: requestAccountOtp,
  })

export const useVerifyAccountOtpMutation = () =>
  useMutation({
    mutationFn: verifyAccountOtp,
  })
