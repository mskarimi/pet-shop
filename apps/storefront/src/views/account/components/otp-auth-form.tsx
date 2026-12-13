"use client"

import { type FormEventHandler, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"

import { Button } from "@components/ui/button"
import { Input } from "@components/ui/input"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@components/ui/input-otp"
import { useTranslate } from "@lib/i18n/client"
import { onlyNumberValue } from "@lib/utils"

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
import { resolvePostLoginRedirect } from "../utils/redirect"

const OTP_ERROR_TRANSLATION_KEYS: Record<string, string> = {
  OTP_PHONE_REQUIRED: "accountOtp.errors.invalidPhone",
  OTP_PHONE_INVALID: "accountOtp.errors.invalidPhone",
  OTP_CODE_REQUIRED: "accountOtp.errors.invalidOtp",
  OTP_CODE_INVALID_FORMAT: "accountOtp.errors.invalidOtp",
  OTP_INVALID: "accountOtp.errors.otpInvalid",
  OTP_EXPIRED: "accountOtp.errors.otpExpired",
  OTP_CONSUMED: "accountOtp.errors.otpConsumed",
  OTP_TOO_MANY_ATTEMPTS: "accountOtp.errors.tooManyAttempts",
  OTP_REQUEST_COOLDOWN: "accountOtp.errors.requestCooldown",
  OTP_TOO_MANY_REQUESTS: "accountOtp.errors.tooManyRequests",
  OTP_SMS_DELIVERY_FAILED: "accountOtp.errors.serviceUnavailable",
  OTP_SMS_PROVIDER_UNAVAILABLE: "accountOtp.errors.serviceUnavailable",
  OTP_INTERNAL_ERROR: "accountOtp.errors.serviceUnavailable",
}

const getOtpErrorCode = (error: unknown): string | null => {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code
  }

  return null
}

const getOtpErrorStatus = (error: unknown): number | null => {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof error.status === "number"
  ) {
    return error.status
  }

  return null
}

export function OtpAuthForm() {
  const searchParams = useSearchParams()
  const { t } = useTranslate("common")
  const [step, setStep] = useState<AccountOtpStep>("phone")
  const [phone, setPhone] = useState("")
  const [otp, setOtp] = useState("")
  const [formError, setFormError] = useState<string | null>(null)
  const [formStatus, setFormStatus] = useState<string | null>(null)
  const [resendSeconds, setResendSeconds] = useState(0)
  const [isRedirecting, setIsRedirecting] = useState(false)
  const otpInputRef = useRef<HTMLInputElement>(null)
  const requestInFlightRef = useRef(false)
  const verifyInFlightRef = useRef(false)

  const requestOtpMutation = useRequestAccountOtpMutation()
  const verifyOtpMutation = useVerifyAccountOtpMutation()

  const normalizedPhone = useMemo(() => onlyNumberValue(phone), [phone])
  const normalizedOtp = useMemo(() => onlyNumberValue(otp), [otp])
  const isRequestingOtp = requestOtpMutation.isPending
  const isVerifyingOtp = verifyOtpMutation.isPending
  const isBusy = isRequestingOtp || isVerifyingOtp || isRedirecting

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

  const showOtpError = (error: unknown) => {
    const code = getOtpErrorCode(error)
    const status = getOtpErrorStatus(error)

    if (code === "OTP_EXPIRED" || code === "OTP_CONSUMED") {
      setOtp("")
      setResendSeconds(0)
    }

    setFormError(
      code && OTP_ERROR_TRANSLATION_KEYS[code]
        ? t(OTP_ERROR_TRANSLATION_KEYS[code])
        : status === 429
          ? t("accountOtp.errors.tooManyRequests")
        : t("accountOtp.errors.serviceUnavailable"),
    )
  }

  const requestOtp = async (isResend = false) => {
    if (requestInFlightRef.current || verifyInFlightRef.current || isRedirecting) {
      return
    }

    requestInFlightRef.current = true
    setFormError(null)
    setFormStatus(null)

    if (!IRAN_MOBILE_PHONE_REGEX.test(normalizedPhone)) {
      setFormError(t("accountOtp.errors.invalidPhone"))
      requestInFlightRef.current = false
      return
    }

    try {
      const response = await requestOtpMutation.mutateAsync({
        phone: normalizedPhone,
      })

      if (!response.success) {
        setFormError(t("accountOtp.errors.serviceUnavailable"))
        return
      }

      setStep("otp")
      setOtp("")
      setResendSeconds(ACCOUNT_OTP_RESEND_DELAY_SECONDS)
      setFormStatus(
        t(isResend ? "accountOtp.status.resendSent" : "accountOtp.status.sent"),
      )
    } catch (error) {
      showOtpError(error)
    } finally {
      requestInFlightRef.current = false
    }
  }

  const verifyOtp = async () => {
    if (verifyInFlightRef.current || isRedirecting) {
      return
    }

    verifyInFlightRef.current = true
    setFormError(null)
    setFormStatus(null)

    if (normalizedOtp.length !== ACCOUNT_OTP_LENGTH) {
      setFormError(t("accountOtp.errors.invalidOtp"))
      verifyInFlightRef.current = false
      otpInputRef.current?.focus()
      return
    }

    try {
      const response = await verifyOtpMutation.mutateAsync({
        phone: normalizedPhone,
        otp: normalizedOtp,
      })

      const destination = resolvePostLoginRedirect(
        searchParams.get("callbackUrl"),
        response.redirectTo,
      )

      setIsRedirecting(true)
      window.location.replace(destination)
    } catch (error) {
      verifyInFlightRef.current = false
      setIsRedirecting(false)
      showOtpError(error)
      otpInputRef.current?.focus()
    }
  }

  const handleSubmit: FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault()

    if (step === "phone") {
      void requestOtp()
      return
    }

    void verifyOtp()
  }

  const handleBackToPhone = () => {
    if (requestInFlightRef.current || verifyInFlightRef.current || isRedirecting) {
      return
    }

    setStep("phone")
    setOtp("")
    setFormError(null)
    setFormStatus(null)
    setResendSeconds(0)
    requestOtpMutation.reset()
    verifyOtpMutation.reset()
  }

  const handleResendOtp = () => {
    if (resendSeconds || isBusy) {
      return
    }

    void requestOtp(true)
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
                setFormStatus(null)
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
                className="font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:text-slate-400"
                onClick={handleBackToPhone}
                disabled={isBusy}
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
                  setFormStatus(null)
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
                className="font-semibold text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:text-slate-400"
                onClick={handleResendOtp}
                disabled={Boolean(resendSeconds) || isBusy}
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

      {formStatus ? (
        <p
          className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
          role="status"
          data-testid="account-otp-status"
        >
          {formStatus}
        </p>
      ) : null}

      <Button
        type="submit"
        size="lg"
        className="mt-6 w-full"
        disabled={isBusy}
        data-testid="account-otp-submit-button"
      >
        {isBusy
          ? t("accountOtp.loading")
          : step === "phone"
            ? t("accountOtp.requestOtp")
            : t("accountOtp.verifyOtp")}
      </Button>
    </form>
  )
}
