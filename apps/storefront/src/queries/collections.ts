"use client"

import { useQuery } from "@tanstack/react-query"
import { collectionService, CollectionListParams } from "@services/collections"

import { queryKeys } from "./keys"

export const useCollectionsQuery = (params?: CollectionListParams) =>
  useQuery({
    queryKey: queryKeys.collections.list(params),
    queryFn: () => collectionService.list(params),
  })

export const useCollectionQuery = (id: string) =>
  useQuery({
    queryKey: queryKeys.collections.detail(id),
    queryFn: () => collectionService.retrieve(id),
    enabled: Boolean(id),
  })
