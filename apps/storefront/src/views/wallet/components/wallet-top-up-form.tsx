"use client"

import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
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
import { useTranslate } from "@lib/i18n/client"
import { getMutationErrorMessage, onlyNumberValue } from "@lib/utils"
import { queryKeys } from "@queries/keys"
import {
  useInitiateWalletTopUpMutation,
  useWalletTopUpStatusQuery,
} from "@queries/wallet"

const TOP_UP_ID_KEYS = ["top_up_id", "topUpId", "top_up", "id"]
const GATEWAY_RETURN_KEYS = ["trx", "mock_status", "status"]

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
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const [redirectError, setRedirectError] = useState<string | null>(null)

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

  const topUpStatusQuery = useWalletTopUpStatusQuery(topUpId)
  const initiateTopUp = useInitiateWalletTopUpMutation()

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

    const tomanAmount = Number(parsedValues.data.amount)
    const rialAmount = tomanAmount * 10

    try {
      const response = await initiateTopUp.mutateAsync(rialAmount)
      const redirectUrl = response.payment?.redirect_url

      if (!redirectUrl) {
        setRedirectError(t("wallet.topUp.missingRedirect"))
        return
      }

      window.location.assign(redirectUrl)
    } catch (error) {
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

      <Form {...form}>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(handleSubmit)}
          noValidate
        >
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
                      field.onChange(onlyNumberValue(event.target.value))
                    }}
                    placeholder={t("wallet.topUp.amountPlaceholder")}
                    variant={fieldState.error ? "error" : "default"}
                    disabled={initiateTopUp.isPending}
                  />
                </FormControl>
                <FormDescription className="mt-0 text-xs leading-6 text-slate-500">
                  {t("wallet.topUp.helper")}
                </FormDescription>
                <FormMessage className="mt-0 text-xs font-bold" />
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
            isLoading={initiateTopUp.isPending}
            loadingContent={t("wallet.topUp.redirecting")}
          >
            {t("wallet.topUp.submit")}
          </Button>
        </form>
      </Form>
    </section>
  )
}
