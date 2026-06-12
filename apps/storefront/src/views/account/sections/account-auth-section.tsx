import { t } from "@lib/i18n"

import { OtpAuthForm } from "../components/otp-auth-form"

export function AccountAuthSection() {
  return (
    <section className="bg-slate-50 px-4 py-8 small:px-8 small:py-12">
      <div className="mx-auto flex max-w-5xl gap-8 overflow-hidden rounded-[2rem] bg-gradient-to-br from-emerald-50 via-white to-amber-50 p-4 small:p-8">
        <div className="flex-col flex-1 justify-between rounded-[1.5rem] bg-slate-950 p-6 text-white small:p-8 hidden md:flex">
          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.24em] text-emerald-300">
              {t("accountOtp.heroEyebrow")}
            </p>
            <h2 className="text-3xl font-bold leading-tight small:text-4xl">
              {t("accountOtp.heroTitle")}
            </h2>
            <p className="mt-4 text-sm leading-7 text-slate-200 small:text-base">
              {t("accountOtp.heroDescription")}
            </p>
          </div>

          <div className="mt-8 grid gap-3 text-sm text-slate-100">
            <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
              {t("accountOtp.benefitFast")}
            </div>
            <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
              {t("accountOtp.benefitSecure")}
            </div>
            <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
              {t("accountOtp.benefitUnified")}
            </div>
          </div>
        </div>

        <OtpAuthForm />
      </div>
    </section>
  )
}
