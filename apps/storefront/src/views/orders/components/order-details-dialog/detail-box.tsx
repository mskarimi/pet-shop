import { EMPTY_ORDER_VALUE } from "../../utils"
import type { DetailRowProps } from "./types"

export function DetailBox({ label, value }: DetailRowProps) {
  return (
    <div className="rounded-2xl bg-slate-50 px-4 py-3">
      <dt className="text-xs font-bold text-slate-500">{label}</dt>
      <dd className="mt-1 break-words font-black text-slate-950">
        {value || EMPTY_ORDER_VALUE}
      </dd>
    </div>
  )
}

export function DetailRow({
  label,
  value,
  emphasized,
  negative,
}: DetailRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-200/70 py-2 last:border-b-0">
      <dt
        className={emphasized ? "font-black text-slate-950" : "text-slate-600"}
      >
        {label}
      </dt>
      <dd
        className={
          emphasized
            ? "text-lg font-black text-emerald-700"
            : negative
              ? "font-bold text-rose-600"
              : "font-bold text-slate-950"
        }
      >
        {negative && value && value !== EMPTY_ORDER_VALUE ? "- " : ""}
        {value || EMPTY_ORDER_VALUE}
      </dd>
    </div>
  )
}
