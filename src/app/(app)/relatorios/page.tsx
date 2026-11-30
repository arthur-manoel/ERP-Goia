import type { Metadata } from "next"
import { TelaRelatorios } from "@/features/relatorios/components/tela-relatorios"

export const metadata: Metadata = { title: "Relatórios" }

export default function Page() {
  return <TelaRelatorios />
}
