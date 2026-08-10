"use client"

import { SubmitEventHandler, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"

import { Button } from "@components/ui/button"
import { Input } from "@components/ui/input"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@components/ui/input-otp"
import { useTranslate } from "@lib/i18n/client"
import { getMutationErrorMessage, onlyNumberValue } from "@lib/utils"

import {
  ACCOUNT_OTP_LENGTH,
  ACCOUNT_OTP_PHONE_MAX_LENGTH,
  ACCOUNT_OTP_RESEND_DELAY_SECONDS,
  IRAN_MOBILE_PHONE_REGEX,
} from "../constants"
import {
  useRequestAccountOtpMutation,
  useVerifyAccountOtpMutation,
} from "../hooks/use-account-otp"
import type { AccountOtpStep } from "../types"

const getSafeCallbackUrl = (callbackUrl: string | null) => {
  if (
    !callbackUrl ||
    !callbackUrl.startsWith("/") ||
    callbackUrl.startsWith("//")
  ) {
    return null
  }

  return callbackUrl
}

export function OtpAuthForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { t } = useTranslate("common")
  const [step, setStep] = useState<AccountOtpStep>("phone")
  const [phone, setPhone] = useState("")
  const [otp, setOtp] = useState("")
  const [formError, setFormError] = useState<string | null>(null)
  const [resendSeconds, setResendSeconds] = useState(0)
  const otpInputRef = useRef<HTMLInputElement>(null)

  const requestOtpMutation = useRequestAccountOtpMutation()
  const verifyOtpMutation = useVerifyAccountOtpMutation()

  const normalizedPhone = useMemo(() => onlyNumberValue(phone), [phone])
  const normalizedOtp = useMemo(() => onlyNumberValue(otp), [otp])
  const isRequestingOtp = requestOtpMutation.isPending
  const isVerifyingOtp = verifyOtpMutation.isPending

  useEffect(() => {
    if (step === "otp") {
      otpInputRef.current?.focus()
    }
  }, [step])

  useEffect(() => {
    if (!resendSeconds) {
      return
    }

    const timer = window.setInterval(() => {
      setResendSeconds((current) => Math.max(current - 1, 0))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [resendSeconds])

  const requestOtp = async () => {
    setFormError(null)

    if (!IRAN_MOBILE_PHONE_REGEX.test(normalizedPhone)) {
      setFormError(t("accountOtp.errors.invalidPhone"))
      return
    }

    try {
      const response = await requestOtpMutation.mutateAsync({
        phone: normalizedPhone,
      })

      if (!response.success) {
        setFormError(
          response.message ?? t("accountOtp.errors.serviceUnavailable"),
        )
        return
      }

      setStep("otp")
      setOtp("")
      setResendSeconds(ACCOUNT_OTP_RESEND_DELAY_SECONDS)
    } catch (error) {
      setFormError(
        getMutationErrorMessage(
          error,
          t("accountOtp.errors.serviceUnavailable"),
        ),
      )
    }
  }

  const verifyOtp = async () => {
    setFormError(null)

    if (normalizedOtp.length !== ACCOUNT_OTP_LENGTH) {
      setFormError(t("accountOtp.errors.invalidOtp"))
      return
    }

    try {
      const response = await verifyOtpMutation.mutateAsync({
        phone: normalizedPhone,
        otp: normalizedOtp,
      })

      const callbackUrl = getSafeCallbackUrl(searchParams.get("callbackUrl"))

      router.refresh()
      router.push(callbackUrl ?? response.redirectTo ?? "/account/profile")
    } catch (error) {
      setFormError(
        getMutationErrorMessage(
          error,
          t("accountOtp.errors.serviceUnavailable"),
        ),
      )
    }
  }

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault()

    if (step === "phone") {
      void requestOtp()
      return
    }

    void verifyOtp()
  }

  const handleBackToPhone = () => {
    setStep("phone")
    setOtp("")
    setFormError(null)
    setResendSeconds(0)
    requestOtpMutation.reset()
    verifyOtpMutation.reset()
  }

  const handleResendOtp = () => {
    if (resendSeconds || isRequestingOtp) {
      return
    }

    void requestOtp()
  }

  return (
    <form
      className="rounded-[2rem] flex-1 border border-emerald-100 bg-white p-5 shadow-xl shadow-emerald-950/5 small:p-8"
      onSubmit={handleSubmit}
      data-testid="account-otp-form"
      noValidate
    >
      <div className="mb-6 space-y-2 text-right">
        <p className="text-xs font-bold uppercase tracking-[0.24em] text-emerald-600">
          {t("accountOtp.formEyebrow")}
        </p>
        <h1 className="text-2xl font-bold text-slate-950 small:text-3xl">
          {step === "phone"
            ? t("accountOtp.phoneTitle")
            : t("accountOtp.otpTitle")}
        </h1>
        <p className="text-sm leading-6 text-slate-600">
          {step === "phone"
            ? t("accountOtp.phoneDescription")
            : t("accountOtp.otpDescription", { phone: normalizedPhone })}
        </p>
      </div>

      <div className="space-y-5">
        {step === "phone" ? (
          <div className="space-y-2">
            <label
              className="text-sm font-semibold text-slate-800"
              htmlFor="account-phone"
            >
              {t("accountOtp.phoneLabel")}
            </label>
            <Input
              id="account-phone"
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              numerical
              maxLength={ACCOUNT_OTP_PHONE_MAX_LENGTH}
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value)
                setFormError(null)
              }}
              className="h-12 rounded-2xl border-slate-200 bg-slate-50 text-left text-base tracking-wider focus-visible:ring-emerald-500"
              dir="ltr"
              placeholder={t("accountOtp.phonePlaceholder")}
              aria-describedby="account-otp-help account-otp-error"
              data-testid="account-phone-input"
              required
            />
            <p id="account-otp-help" className="text-xs text-slate-500">
              {t("accountOtp.phoneHelp")}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <span>{t("accountOtp.sentTo", { phone: normalizedPhone })}</span>
              <button
                type="button"
                className="font-semibold underline underline-offset-4"
                onClick={handleBackToPhone}
                data-testid="account-change-phone-button"
              >
                {t("accountOtp.changePhone")}
              </button>
            </div>

            <div className="space-y-3">
              <label
                className="text-sm font-semibold text-slate-800"
                htmlFor="account-otp"
              >
                {t("accountOtp.otpLabel")}
              </label>
              <InputOTP
                ref={otpInputRef}
                id="account-otp"
                maxLength={ACCOUNT_OTP_LENGTH}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={otp}
                onChange={(value) => {
                  setOtp(onlyNumberValue(value))
                  setFormError(null)
                }}
                containerClassName="justify-center gap-2 small:gap-3 dir-ltr"
                aria-describedby="account-otp-error"
                data-testid="account-otp-input"
              >
                <InputOTPGroup className="gap-2 small:gap-3">
                  {Array.from({ length: ACCOUNT_OTP_LENGTH }, (_, index) => (
                    <InputOTPSlot
                      key={index}
                      index={index}
                      className="h-11 w-10 rounded-2xl border border-slate-200 bg-slate-50 text-base font-bold shadow-none first:rounded-2xl first:border last:rounded-2xl small:h-12 small:w-12"
                    />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            </div>

            <div className="flex justify-center text-sm text-slate-600">
              <button
                type="button"
                className="font-semibold text-emerald-700 disabled:text-slate-400"
                onClick={handleResendOtp}
                disabled={Boolean(resendSeconds) || isRequestingOtp}
                data-testid="account-resend-otp-button"
              >
                {resendSeconds
                  ? t("accountOtp.resendCountdown", {
                      seconds: resendSeconds,
                    })
                  : t("accountOtp.resendOtp")}
              </button>
            </div>
          </div>
        )}
      </div>

      {formError ? (
        <p
          id="account-otp-error"
          className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600"
          role="alert"
          data-testid="account-otp-error"
        >
          {formError}
        </p>
      ) : null}

      <Button
        type="submit"
        size="lg"
        className="mt-6 w-full"
        disabled={isRequestingOtp || isVerifyingOtp}
        data-testid="account-otp-submit-button"
      >
        {isRequestingOtp || isVerifyingOtp
          ? t("accountOtp.loading")
          : step === "phone"
            ? t("accountOtp.requestOtp")
            : t("accountOtp.verifyOtp")}
      </Button>
    </form>
  )
}
