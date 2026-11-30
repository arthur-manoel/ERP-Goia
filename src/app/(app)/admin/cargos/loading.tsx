import { PageHeader } from "@/components/layout/page-header"
import { Skeleton } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <>
      <PageHeader titulo="Cargos" />
      <Skeleton
        role="status"
        aria-label="Carregando cargos"
        className="h-64 w-full"
      />
    </>
  )
}
