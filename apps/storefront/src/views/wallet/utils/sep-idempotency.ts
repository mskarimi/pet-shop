export const SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX = "petshop:wallet-top-up:sep-key"

type StoredSepIdempotencyRecord = {
  customerId?: string
  key?: string
  rialAmount?: number
}

const getDefaultSessionStorage = (): Storage | null => {
  if (typeof window === "undefined") {
    return null
  }

  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

const generateIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `wtu_${crypto.randomUUID()}`
  }

  return `wtu_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`
}

export const getSepIdempotencyStorageKey = (customerId: string) =>
  `${SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX}:${customerId}`

/**
 * Resolves or issues a customer-scoped SEP top-up idempotency key for a Rial amount.
 */
export const getOrCreateSepIdempotencyKey = (
  customerId: string | null | undefined,
  rialAmount: number,
  storage: Storage | null = getDefaultSessionStorage(),
): string => {
  const normalizedCustomerId = customerId?.trim()

  if (!normalizedCustomerId || !storage) {
    return generateIdempotencyKey()
  }

  const storageKey = getSepIdempotencyStorageKey(normalizedCustomerId)

  try {
    const raw = storage.getItem(storageKey)
    if (raw) {
      const parsed = JSON.parse(raw) as StoredSepIdempotencyRecord
      if (
        parsed.customerId === normalizedCustomerId &&
        parsed.rialAmount === rialAmount &&
        typeof parsed.key === "string" &&
        parsed.key.length > 0
      ) {
        return parsed.key
      }
    }
  } catch {
    // Ignore storage parse failures and issue a fresh key.
  }

  const key = generateIdempotencyKey()

  try {
    storage.setItem(
      storageKey,
      JSON.stringify({
        customerId: normalizedCustomerId,
        key,
        rialAmount,
      }),
    )
  } catch {
    // Ignore storage write failures.
  }

  return key
}

/**
 * Clears the stored SEP top-up idempotency key for a customer and any legacy unscoped entry.
 */
export const clearSepIdempotencyKey = (
  customerId?: string | null,
  storage: Storage | null = getDefaultSessionStorage(),
) => {
  if (!storage) {
    return
  }

  const normalizedCustomerId = customerId?.trim()

  try {
    if (normalizedCustomerId) {
      storage.removeItem(getSepIdempotencyStorageKey(normalizedCustomerId))
    }
    storage.removeItem(SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX)
  } catch {
    // Ignore storage removal failures.
  }
}

/**
 * Clears all customer-scoped and legacy SEP top-up idempotency keys from sessionStorage.
 */
export const clearAllSepIdempotencyKeys = (
  storage: Storage | null = getDefaultSessionStorage(),
) => {
  if (!storage) {
    return
  }

  try {
    const scopedPrefix = `${SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX}:`
    const keysToRemove: string[] = [SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX]

    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key && key.startsWith(scopedPrefix)) {
        keysToRemove.push(key)
      }
    }

    for (const key of keysToRemove) {
      storage.removeItem(key)
    }
  } catch {
    // Ignore storage removal failures.
  }
}
