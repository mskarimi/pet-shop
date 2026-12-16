import { Alert, Button, Container, Heading, Skeleton, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { Link, useLocation, useParams } from "react-router-dom"
import type { SepAttemptDetail } from "../../../../workflows/order/sep-attempt-read"
import { SepOriginalResolution } from "../../../widgets/sep-original-resolution"
import { SepAttemptEvidenceView } from "../../../widgets/sep-attempt-evidence"

class AttemptFetchError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export default function SepPaymentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const state = location.state as { returnSearch?: string } | null
  const backTo = state?.returnSearch ? `/sep-payments${state.returnSearch}` : "/sep-payments"

  const detailQuery = useQuery({
    queryKey: ["sep-attempt", id],
    enabled: Boolean(id),
    retry: (failureCount, error) => !(error instanceof AttemptFetchError && error.status === 404) && failureCount < 1,
    queryFn: async (): Promise<SepAttemptDetail> => {
      const response = await fetch(`/admin/sep-attempts/${encodeURIComponent(id!)}`, { cache: "no-store" })
      if (response.status === 404) {
        throw new AttemptFetchError("SEP payment attempt not found.", 404)
      }
      if (!response.ok) {
        throw new AttemptFetchError(`SEP payment attempt could not be loaded (HTTP ${response.status}).`, response.status)
      }
      return response.json()
    },
  })

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="small" variant="secondary" asChild>
          <Link to={backTo}>← Back to Payments</Link>
        </Button>
        {detailQuery.data?.order_id && (
          <Button size="small" variant="secondary" asChild>
            <Link to={`/orders/${encodeURIComponent(detailQuery.data.order_id)}`}>
              {detailQuery.data.order_display_id
                ? `View Order #${detailQuery.data.order_display_id}`
                : `View Order ${detailQuery.data.order_id}`}
            </Link>
          </Button>
        )}
      </div>

      {!id && (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h1">SEP payment attempt</Heading>
          </div>
          <div className="px-6 py-4">
            <Alert variant="error">Missing attempt identifier.</Alert>
          </div>
        </Container>
      )}

      {id && detailQuery.isPending && (
        <Container className="flex flex-col gap-y-3 p-6" role="status" aria-live="polite">
          <Text size="small" className="text-ui-fg-subtle">Loading SEP payment attempt…</Text>
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </Container>
      )}

      {id && detailQuery.isError && (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h1">SEP payment attempt</Heading>
          </div>
          <div className="flex flex-col gap-y-3 px-6 py-4">
            <Alert variant="error">{detailQuery.error.message}</Alert>
            <div className="flex flex-wrap items-center gap-2">
              {!(detailQuery.error instanceof AttemptFetchError && detailQuery.error.status === 404) && (
                <Button size="small" variant="secondary" onClick={() => detailQuery.refetch()}>
                  Retry
                </Button>
              )}
              <Button size="small" variant="secondary" asChild>
                <Link to={backTo}>Return to Payments</Link>
              </Button>
            </div>
          </div>
        </Container>
      )}

      {id && detailQuery.data && !detailQuery.isError && (
        <SepAttemptEvidenceView
          attempt={detailQuery.data}
          onRefresh={() => { void detailQuery.refetch() }}
          isRefreshing={detailQuery.isFetching}
        />
      )}
      {id && detailQuery.data && (
        <SepOriginalResolution
          key={id}
          endpoint={`/admin/sep-attempts/${encodeURIComponent(id)}/original-resolution`}
          onResolved={() => { void detailQuery.refetch() }}
        />
      )}
    </div>
  )
}
