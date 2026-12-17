"use client"

import Link from "next/link"

import { Button } from "@components/ui"
import { cn } from "@lib/utils"

type PaymentResultSessionCardProps =
  | {
      mode: "sign_in"
      title: string
      description: string
      actionLabel: string
      homeLabel: string
      signInHref: string
    }
  | {
      mode: "error"
      title: string
      description: string
      actionLabel: string
      homeLabel: string
      isRetrying?: boolean
      onRetry: () => void
    }

export function PaymentResultSessionCard(props: PaymentResultSessionCardProps) {
  const isSignIn = props.mode === "sign_in"

  return (
    <section
      className="overflow-hidden rounded-[2rem] bg-white shadow-xl shadow-slate-200/70 ring-1 ring-slate-100"
      data-testid={
        isSignIn
          ? "payment-result-sign-in-prompt"
          : "payment-result-session-error"
      }
    >
      <div
        className={cn(
          "bg-gradient-to-l p-6 text-center small:p-8",
          isSignIn
            ? "from-amber-50 via-white to-white"
            : "from-rose-50 via-white to-white",
        )}
      >
        <div
          className={cn(
            "mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full text-4xl font-black ring-8",
            isSignIn
              ? "bg-amber-100 text-amber-700 ring-amber-200"
              : "bg-rose-100 text-rose-700 ring-rose-200",
          )}
          aria-hidden="true"
        >
          !
        </div>
        <h1 className="text-2xl font-black tracking-tight text-slate-950 small:text-3xl">
          {props.title}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm font-medium leading-7 text-slate-600 small:text-base">
          {props.description}
        </p>
      </div>

      <div className="grid gap-3 p-5 small:grid-cols-2 small:p-7">
        {isSignIn ? (
          <Button
            asChild
            size="lg"
            className="w-full"
            data-testid="payment-result-sign-in-link"
          >
            <Link href={props.signInHref}>{props.actionLabel}</Link>
          </Button>
        ) : (
          <Button
            type="button"
            size="lg"
            className="w-full"
            isLoading={props.isRetrying}
            disabled={props.isRetrying}
            onClick={props.onRetry}
            data-testid="payment-result-session-retry"
          >
            {props.actionLabel}
          </Button>
        )}

        <Button asChild variant="outline" size="lg" className="w-full">
          <Link href="/">{props.homeLabel}</Link>
        </Button>
      </div>
    </section>
  )
}
