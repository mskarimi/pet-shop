"use server"

import { collectionService } from "@services/collections"
import { HttpTypes } from "@medusajs/types"

export const retrieveCollection = async (id: string) => {
  return await collectionService
    .retrieve(id)
    .then(({ collection }) => collection)
}

export const listCollections = async (
  queryParams: Record<string, string> = {},
): Promise<{ collections: HttpTypes.StoreCollection[]; count: number }> => {
  queryParams.limit = queryParams.limit || "100"
  queryParams.offset = queryParams.offset || "0"

  return await collectionService
    .list(queryParams)
    .then(({ collections }) => ({ collections, count: collections.length }))
}

export const getCollectionByHandle = async (
  handle: string,
): Promise<HttpTypes.StoreCollection | null> => {
  return await collectionService
    .list({ handle, fields: "*products" })
    .then(({ collections }) => collections[0] || null)
}
