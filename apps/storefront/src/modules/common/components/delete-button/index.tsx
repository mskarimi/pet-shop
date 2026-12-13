import { Spinner, Trash } from "@medusajs/icons"
import { clx } from "@modules/common/components/ui"
import { useDeleteCartLineItemMutation } from "@queries/cart"

const DeleteButton = ({
  id,
  children,
  className,
  variant = "default",
  "data-testid": dataTestId,
  cartId,
}: {
  id: string
  cartId?: string
  children?: React.ReactNode
  className?: string
  variant?: "default" | "destructive"
  "data-testid"?: string
}) => {
  const deleteLineItemMutation = useDeleteCartLineItemMutation()

  const handleDelete = (id: string) => {
    deleteLineItemMutation.mutate({ cartId, lineId: id })
  }

  return (
    <div
      className={clx(
        "flex items-center justify-between text-small-regular",
        className
      )}
    >
      <button
        className={clx(
          "flex cursor-pointer items-center gap-x-1",
          variant === "destructive"
            ? "min-h-11 rounded-lg px-2 font-semibold text-red-700"
            : "text-ui-fg-subtle hover:text-ui-fg-base",
        )}
        onClick={() => handleDelete(id)}
        data-testid={dataTestId}
        aria-label={typeof children === "string" ? children : undefined}
      >
        {deleteLineItemMutation.isPending ? (
          <Spinner className="animate-spin" />
        ) : (
          <Trash />
        )}
        <span>{children}</span>
      </button>
    </div>
  )
}

export default DeleteButton
