"use client"

import { useQuery } from "@tanstack/react-query"

import { walletQueryOptions } from "./wallet-options"

export const useStoreCreditAccountsQuery = () => useQuery(walletQueryOptions())
