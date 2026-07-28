import { Container, Skeleton } from "@components/ui"
export default function Loading() {
  return (
    <Container size="narrow" className="py-8 small:py-12">
      <Skeleton className="h-5 w-52" />
      <Skeleton className="mt-7 h-8 w-24 rounded-full" />
      <Skeleton className="mt-4 h-24 w-full max-w-4xl small:h-32" />
      <Skeleton className="mt-5 h-16 w-full max-w-3xl" />
      <Skeleton className="mt-6 h-5 w-72 max-w-full" />
      <Skeleton className="mt-8 aspect-[16/10] w-full rounded-large small:mt-10 small:aspect-[16/8]" />
      <div className="mx-auto mt-9 max-w-3xl small:mt-12">
        <Skeleton className="h-7 w-2/5" />
        <Skeleton className="mt-5 h-5 w-full" />
        <Skeleton className="mt-3 h-5 w-[92%]" />
        <Skeleton className="mt-3 h-5 w-[78%]" />
        <Skeleton className="mt-10 h-7 w-1/3" />
        <Skeleton className="mt-5 h-5 w-full" />
        <Skeleton className="mt-3 h-5 w-[88%]" />
      </div>
    </Container>
  )
}
