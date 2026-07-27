import { Container, Skeleton } from "@components/ui"
export default function Loading() {
  return (
    <Container size="narrow" className="py-10">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-6 h-16 w-full" />
      <Skeleton className="mt-8 aspect-video w-full" />
      <Skeleton className="mt-8 h-72 w-full" />
    </Container>
  )
}
