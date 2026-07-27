import { Container, Skeleton } from "@components/ui"
export default function Loading() {
  return (
    <Container className="py-10">
      <Skeleton className="h-12 w-48" />
      <div className="mt-10 grid gap-5 xsmall:grid-cols-2 small:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-80" />
        ))}
      </div>
    </Container>
  )
}
