"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { useForm } from "react-hook-form"
import { z } from "zod"

import {
  Button,
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
} from "@components/ui"
import type { WalletTopUpMethod } from "@lib/api/services/wallet"
import { useTranslate } from "@lib/i18n/client"
import { convertToLocale } from "@lib/util/money"
import { cn, getMutationErrorMessage, onlyNumberValue } from "@lib/utils"
import { queryKeys } from "@queries/keys"
import {
  useCustomerWalletQuery,
  useInitiateWalletTopUpMutation,
  useWalletTopUpStatusQuery,
} from "@queries/wallet"
import {
  evaluateWalletTopUpAmount,
  extractSepTopUpBounds,
  getRepresentableTomanBoundsInRial,
  parseWalletTopUpTomanToRial,
} from "../utils/top-up-amount"

const TOP_UP_ID_KEYS = ["top_up_id", "topUpId", "top_up", "id"]
const GATEWAY_RETURN_KEYS = ["trx", "mock_status", "status"]
const SEP_IDEMPOTENCY_STORAGE_KEY = "petshop:wallet-top-up:sep-key"

type WalletTopUpFormValues = {
  amount: string
}

type TranslateFn = ReturnType<typeof useTranslate>["t"]

const getTopUpIdFromParams = (params: URLSearchParams) => {
  for (const key of TOP_UP_ID_KEYS) {
    const value = params.get(key)?.trim()

    if (value) {
      return value
    }
  }

  return null
}

const generateIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `wtu_${crypto.randomUUID()}`
  }
  return `wtu_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`
}

const getOrCreateSepIdempotencyKey = (rialAmount: number): string => {
  if (typeof window === "undefined") return generateIdempotencyKey()
  try {
    const raw = window.sessionStorage.getItem(SEP_IDEMPOTENCY_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { key?: string; rialAmount?: number }
      if (parsed.key && parsed.rialAmount === rialAmount) {
        return parsed.key
      }
    }
  } catch {
    // Ignore storage parse failures and issue a fresh key.
  }
  const key = generateIdempotencyKey()
  try {
    window.sessionStorage.setItem(
      SEP_IDEMPOTENCY_STORAGE_KEY,
      JSON.stringify({ key, rialAmount }),
    )
  } catch {
    // Ignore storage write failures.
  }
  return key
}

const clearSepIdempotencyKey = () => {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(SEP_IDEMPOTENCY_STORAGE_KEY)
  } catch {
    // Ignore storage removal failures.
  }
}

const createWalletTopUpSchema = (t: TranslateFn) =>
  z.object({
    amount: z
      .string()
      .trim()
      .min(1, t("wallet.topUp.validation.required"))
      .regex(/^\d+$/, t("wallet.topUp.validation.numeric"))
      .refine((value) => {
        const tomanAmount = Number(value)

        return Number.isSafeInteger(tomanAmount) && tomanAmount > 0
      }, t("wallet.topUp.validation.positive")),
  })

export function WalletTopUpForm() {
  const { t } = useTranslate()
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const [redirectError, setRedirectError] = useState<string | null>(null)
  const [selectedMethod, setSelectedMethod] = useState<WalletTopUpMethod | null>(null)

  const form = useForm<WalletTopUpFormValues>({
    defaultValues: {
      amount: "",
    },
  })

  const topUpSchema = useMemo(() => createWalletTopUpSchema(t), [t])

  const topUpId = useMemo(
    () => getTopUpIdFromParams(searchParams),
    [searchParams],
  )
  const hasGatewayReturnParams = useMemo(
    () => GATEWAY_RETURN_KEYS.some((key) => searchParams.has(key)),
    [searchParams],
  )

  const walletQuery = useCustomerWalletQuery()
  const topUpStatusQuery = useWalletTopUpStatusQuery(topUpId)
  const initiateTopUp = useInitiateWalletTopUpMutation()

  const methods = walletQuery.data?.top_up?.methods
  const sepAvailable = Boolean(methods?.sep.enabled && methods?.sep.eligible)
  const mockAvailable =
    process.env.NODE_ENV !== "production" && Boolean(methods?.mock.enabled)
  const activeMethod: WalletTopUpMethod | null =
    selectedMethod === "sep" && sepAvailable
      ? "sep"
      : selectedMethod === "mock" && mockAvailable
        ? "mock"
        : sepAvailable
          ? "sep"
          : mockAvailable
            ? "mock"
            : null

  const availableMethods: WalletTopUpMethod[] = [
    ...(sepAvailable ? (["sep"] as const) : []),
    ...(mockAvailable ? (["mock"] as const) : []),
  ]

  const watchedAmount = form.watch("amount")
  const sepBounds = extractSepTopUpBounds(methods?.sep)
  const sepMinAmount = sepBounds?.minAmount ?? null
  const sepMaxAmount = sepBounds?.maxAmount ?? null
  const formattedSepRange = useMemo(() => {
    if (sepMinAmount === null || sepMaxAmount === null) return null
    const { minRial, maxRial } = getRepresentableTomanBoundsInRial({
      minAmount: sepMinAmount,
      maxAmount: sepMaxAmount,
    })
    return {
      min: convertToLocale({ amount: minRial, currency_code: "irr" }),
      max: convertToLocale({ amount: maxRial, currency_code: "irr" }),
    }
  }, [sepMinAmount, sepMaxAmount])
  const amountEvaluation = evaluateWalletTopUpAmount(
    watchedAmount,
    activeMethod,
    sepBounds,
  )
  const hasAmountInput = onlyNumberValue(watchedAmount).length > 0
  const liveAmountError = (() => {
    if (!hasAmountInput) return null
    if (amountEvaluation.reason === "invalid_positive") {
      return t("wallet.topUp.validation.positive")
    }
    if (
      amountEvaluation.reason === "below_min" ||
      amountEvaluation.reason === "above_max" ||
      amountEvaluation.reason === "out_of_range"
    ) {
      return formattedSepRange
        ? t("wallet.topUp.validation.range", formattedSepRange)
        : t("wallet.topUp.sepBoundsUnavailable")
    }
    return null
  })()

  useEffect(() => {
    if (!topUpId && !hasGatewayReturnParams) {
      return
    }

    void Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.me }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.wallet.storeCreditAccounts,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.topUps }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.wallet.transactionsAll,
      }),
    ])
  }, [hasGatewayReturnParams, queryClient, topUpId])

  useEffect(() => {
    if (!topUpId || topUpStatusQuery.isFetching) {
      return
    }

    const cleanUrl = window.location.pathname
    window.history.replaceState(null, "", cleanUrl)
  }, [topUpId, topUpStatusQuery.isFetching])

  const handleSubmit = async (values: WalletTopUpFormValues) => {
    setRedirectError(null)

    if (!activeMethod) {
      setRedirectError(t("wallet.topUp.unavailable"))
      return
    }

    const parsedValues = topUpSchema.safeParse({
      amount: onlyNumberValue(values.amount),
    })

    if (!parsedValues.success) {
      const amountError = parsedValues.error.issues.find(
        (issue) => issue.path[0] === "amount",
      )

      form.setError("amount", {
        type: "zod",
        message: amountError?.message ?? t("wallet.topUp.validation.positive"),
      })
      return
    }

    const converted = parseWalletTopUpTomanToRial(parsedValues.data.amount)
    if (!converted.valid) {
      form.setError("amount", {
        type: "manual",
        message:
          converted.reason === "out_of_range" && formattedSepRange
            ? t("wallet.topUp.validation.range", formattedSepRange)
            : t("wallet.topUp.validation.positive"),
      })
      return
    }

    const rialAmount = converted.rialAmount

    if (activeMethod === "sep") {
      if (!sepBounds) {
        form.setError("amount", {
          type: "manual",
          message: t("wallet.topUp.sepBoundsUnavailable"),
        })
        return
      }
      if (rialAmount < sepBounds.minAmount || rialAmount > sepBounds.maxAmount) {
        form.setError("amount", {
          type: "manual",
          message: formattedSepRange
            ? t("wallet.topUp.validation.range", formattedSepRange)
            : t("wallet.topUp.sepBoundsUnavailable"),
        })
        return
      }
    }

    const idempotencyKey =
      activeMethod === "sep" ? getOrCreateSepIdempotencyKey(rialAmount) : undefined

    try {
      const response = await initiateTopUp.mutateAsync({
        amount: rialAmount,
        method: activeMethod,
        ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      })
      const redirectUrl = response.payment?.redirect_url

      if (redirectUrl) {
        clearSepIdempotencyKey()
        window.location.assign(redirectUrl)
        return
      }

      if (response.top_up?.status === "failed") {
        clearSepIdempotencyKey()
        setRedirectError(t("wallet.topUp.errorDescription"))
        return
      }

      if (response.top_up?.id) {
        clearSepIdempotencyKey()
        router.push(
          `/payment-result?type=wallet_top_up&top_up_id=${encodeURIComponent(response.top_up.id)}`,
        )
        return
      }

      setRedirectError(t("wallet.topUp.missingRedirect"))
    } catch (error) {
      if (activeMethod === "sep") {
        // Rotate key only on definitive non-network rejection/issuance failure so
        // explicit retry starts a fresh attempt, while network timeouts retain
        // the stored key on page reload or automatic transport retry.
        const errStatus =
          (error as { status?: number; response?: { status?: number } })?.status ??
          (error as { response?: { status?: number } })?.response?.status
        if (errStatus && errStatus >= 400) {
          clearSepIdempotencyKey()
        }
      }
      setRedirectError(
        getMutationErrorMessage(error, t("wallet.topUp.errorDescription")),
      )
    }
  }

  const status = topUpStatusQuery.data?.top_up.status
  const statusMessage = status
    ? t(`wallet.topUp.return.${status}`)
    : hasGatewayReturnParams
      ? t("wallet.topUp.return.checking")
      : null

  return (
    <section className="rounded-3xl border border-slate-100 bg-white p-5 text-right shadow-[0_20px_70px_-42px_rgba(15,23,42,0.35)] small:p-7">
      <div className="mb-5">
        <h2 className="text-xl font-black text-slate-950">
          {t("wallet.topUp.title")}
        </h2>
        <p className="mt-2 text-sm leading-7 text-slate-500">
          {t("wallet.topUp.description")}
        </p>
      </div>

      {statusMessage ? (
        <div className="mb-5 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm font-bold leading-7 text-emerald-800">
          {statusMessage}
        </div>
      ) : null}

      {!walletQuery.isPending && availableMethods.length === 0 ? (
        <p className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-7 text-slate-600">
          {t("wallet.topUp.unavailable")}
        </p>
      ) : (
        <Form {...form}>
          <form
            className="space-y-4"
            onSubmit={form.handleSubmit(handleSubmit)}
            noValidate
          >
            {availableMethods.length > 1 ? (
              <div className="space-y-2">
                <p className="text-sm font-bold text-slate-800">
                  {t("wallet.topUp.methodLabel")}
                </p>
                <div className="grid gap-3 small:grid-cols-2">
                  {availableMethods.map((method) => {
                    const selected = activeMethod === method
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setRedirectError(null)
                          setSelectedMethod(method)
                        }}
                        className={cn(
                          "rounded-2xl border px-4 py-3 text-start transition",
                          selected
                            ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-200",
                        )}
                      >
                        <span className="block text-sm font-black">
                          {t(`wallet.topUp.methods.${method}`)}
                        </span>
                        <span className="mt-1 block text-xs text-slate-500">
                          {t(`wallet.topUp.methods.${method}Description`)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            <FormField
              control={form.control}
              name="amount"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel className="mb-0 block text-sm font-bold text-slate-800">
                    {t("wallet.topUp.amountLabel")}
                  </FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      autoComplete="off"
                      numberWithComma
                      value={field.value}
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        form.clearErrors("amount")
                        setRedirectError(null)
                        field.onChange(onlyNumberValue(event.target.value))
                      }}
                      placeholder={t("wallet.topUp.amountPlaceholder")}
                      variant={
                        fieldState.error || liveAmountError
                          ? "error"
                          : "default"
                      }
                      disabled={initiateTopUp.isPending}
                    />
                  </FormControl>
                  <FormDescription className="mt-0 space-y-1 text-xs leading-6 text-slate-500">
                    <span className="block">{t("wallet.topUp.helper")}</span>
                    {activeMethod === "sep" && formattedSepRange ? (
                      <span className="block font-semibold text-slate-700">
                        {t("wallet.topUp.sepRangeHelper", formattedSepRange)}
                      </span>
                    ) : activeMethod === "sep" && !walletQuery.isPending ? (
                      <span className="block font-semibold text-amber-700">
                        {t("wallet.topUp.sepBoundsUnavailable")}
                      </span>
                    ) : null}
                  </FormDescription>
                  {fieldState.error ? (
                    <FormMessage className="mt-0 text-xs font-bold" />
                  ) : liveAmountError ? (
                    <p
                      role="alert"
                      className="mt-0 text-xs font-bold text-rose-600"
                    >
                      {liveAmountError}
                    </p>
                  ) : (
                    <FormMessage className="mt-0 text-xs font-bold" />
                  )}
                </FormItem>
              )}
            />

            {redirectError ? (
              <div className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm leading-7 text-rose-700">
                {redirectError}
              </div>
            ) : null}

            <Button
              type="submit"
              className="w-full small:w-auto"
              disabled={
                !activeMethod ||
                initiateTopUp.isPending ||
                !amountEvaluation.canSubmit
              }
              isLoading={initiateTopUp.isPending}
              loadingContent={t("wallet.topUp.redirecting")}
            >
              {t("wallet.topUp.submit")}
            </Button>
          </form>
        </Form>
      )}
    </section>
  )
}
