import type { Metadata } from "next"
import { PageHeader } from "@/components/layout/page-header"
import { TelaPdv } from "@/features/vendas/components/tela-pdv"

export const metadata: Metadata = { title: "Vendas da Loja" }

export default function Page() {
  return (
    <>
      <PageHeader
        titulo="Vendas da Loja"
        descricao="Registre vendas de balcão e acompanhe seus pagamentos."
      />
      <TelaPdv />
    </>
  )
}
