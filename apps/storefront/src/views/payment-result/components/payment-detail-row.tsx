type PaymentDetailRowProps = {
  label: string
  value: string
}

export function PaymentDetailRow({ label, value }: PaymentDetailRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-3 last:border-b-0">
      <dt className="text-sm font-bold text-slate-500">{label}</dt>
      <dd
        className="max-w-[60%] break-words text-left text-sm font-black text-slate-900"
        dir="ltr"
      >
        {value}
      </dd>
    </div>
  )
}
