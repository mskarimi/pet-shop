import "server-only"
import { revalidateTag } from "next/cache"
import { cookies as nextCookies } from "next/headers"

export const getAuthHeaders = async (): Promise<
  { authorization: string } | Record<string, never>
> => {
  try {
    const cookies = await nextCookies()
    const token = cookies.get("_medusa_jwt")?.value

    if (!token) {
      return {}
    }

    return { authorization: `Bearer ${token}` }
  } catch {
    return {}
  }
}

export const getStoreRequestHeaders = async (): Promise<
  Record<string, string>
> => ({
  ...(await getAuthHeaders()),
})

export const CACHE_TAGS = {
  carts: "carts",
  customers: "customers",
  fulfillment: "fulfillment",
  orders: "orders",
  wallet: "wallet",
} as const

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS]

const CACHE_ID_MAX_LENGTH = 128
const CACHE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/

const getSafeCacheId = (cacheId: string | undefined): string | null => {
  if (!cacheId || cacheId.length > CACHE_ID_MAX_LENGTH) {
    return null
  }

  return CACHE_ID_PATTERN.test(cacheId) ? cacheId : null
}

export const getCacheTag = async (tag: CacheTag): Promise<string> => {
  try {
    const cookies = await nextCookies()
    const cacheId = getSafeCacheId(cookies.get("_medusa_cache_id")?.value)

    if (!cacheId) {
      return ""
    }

    return `${tag}-${cacheId}`
  } catch {
    return ""
  }
}

export const getCacheOptions = async (
  tag: CacheTag,
): Promise<{ tags: string[] } | Record<string, never>> => {
  const cacheTag = await getCacheTag(tag)

  if (!cacheTag) {
    return {}
  }

  return { tags: [cacheTag] }
}

export const revalidateCacheTag = async (tag: CacheTag): Promise<void> => {
  const cacheTag = await getCacheTag(tag)

  if (!cacheTag) {
    return
  }

  revalidateTag(cacheTag)
}

export const setAuthToken = async (token: string) => {
  const cookies = await nextCookies()
  cookies.set("_medusa_jwt", token, {
    maxAge: 60 * 60 * 24 * 7,
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  })
}

export const removeAuthToken = async () => {
  const cookies = await nextCookies()
  cookies.set("_medusa_jwt", "", {
    maxAge: -1,
  })
}

export const getCartId = async () => {
  const cookies = await nextCookies()
  return cookies.get("_medusa_cart_id")?.value
}

export const setCartId = async (cartId: string) => {
  const cookies = await nextCookies()
  cookies.set("_medusa_cart_id", cartId, {
    maxAge: 60 * 60 * 24 * 7,
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  })
}

export const removeCartId = async () => {
  const cookies = await nextCookies()
  cookies.set("_medusa_cart_id", "", {
    maxAge: -1,
  })
}
