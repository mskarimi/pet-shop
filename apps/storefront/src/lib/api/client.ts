import axios, { AxiosHeaders, AxiosRequestConfig } from "axios"

import {
  API_TIMEOUT_MS,
  MEDUSA_BACKEND_URL,
  MEDUSA_LOCALE,
  MEDUSA_PUBLISHABLE_KEY,
} from "./config"
import { normalizeApiError } from "./errors"

export type ApiRequestOptions = Omit<
  AxiosRequestConfig,
  "url" | "method" | "data" | "params"
> & {
  params?: object
}

const appendParam = (
  searchParams: URLSearchParams,
  key: string,
  value: unknown,
) => {
  if (value === undefined || value === null) {
    return
  }

  if (Array.isArray(value)) {
    value.forEach((item) => appendParam(searchParams, `${key}[]`, item))
    return
  }

  if (value instanceof Date) {
    searchParams.append(key, value.toISOString())
    return
  }

  searchParams.append(key, String(value))
}

export const apiClient = axios.create({
  baseURL: MEDUSA_BACKEND_URL,
  timeout: API_TIMEOUT_MS,
  withCredentials: true,
  paramsSerializer: (params: object) => {
    const searchParams = new URLSearchParams()

    Object.entries(params).forEach(([key, value]) => {
      appendParam(searchParams, key, value)
    })

    return searchParams.toString()
  },
})

apiClient.interceptors.request.use((config) => {
  const headers = AxiosHeaders.from(config.headers)
  headers.set("x-medusa-locale", MEDUSA_LOCALE)

  if (MEDUSA_PUBLISHABLE_KEY) {
    headers.set("x-publishable-api-key", MEDUSA_PUBLISHABLE_KEY)
  }

  config.headers = headers
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => Promise.reject(normalizeApiError(error)),
)

export async function apiGet<TResponse>(
  url: string,
  config?: ApiRequestOptions,
) {
  const response = await apiClient.get<TResponse>(url, config)
  return response.data
}

export async function apiGetFromSameOrigin<TResponse>(
  url: string,
  config?: ApiRequestOptions,
) {
  const response = await apiClient.get<TResponse>(url, {
    ...config,
    baseURL: "",
  })
  return response.data
}

export async function apiPost<TResponse, TBody = unknown>(
  url: string,
  body?: TBody,
  config?: ApiRequestOptions,
) {
  const response = await apiClient.post<TResponse>(url, body, config)
  return response.data
}

export async function apiPostFromSameOrigin<TResponse, TBody = unknown>(
  url: string,
  body?: TBody,
  config?: ApiRequestOptions,
) {
  const response = await apiClient.post<TResponse>(url, body, {
    ...config,
    baseURL: "",
  })
  return response.data
}

export async function apiPatch<TResponse, TBody = unknown>(
  url: string,
  body?: TBody,
  config?: ApiRequestOptions,
) {
  const response = await apiClient.patch<TResponse>(url, body, config)
  return response.data
}

export async function apiDelete<TResponse>(
  url: string,
  config?: ApiRequestOptions,
) {
  const response = await apiClient.delete<TResponse>(url, config)
  return response.data
}
