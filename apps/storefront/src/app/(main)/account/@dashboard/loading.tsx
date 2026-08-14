import Spinner from "@modules/common/icons/spinner"

export default function Loading() {
  return (
    <div className="flex items-center justify-center h-[60vh] w-full max-h-full text-ui-fg-base">
      <Spinner size={36} />
    </div>
  )
}
