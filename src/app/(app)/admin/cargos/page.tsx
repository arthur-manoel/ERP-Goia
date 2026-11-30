import type { Metadata } from "next"
import { TelaCargos } from "@/features/cargos/components/tela-cargos"

export const metadata: Metadata = { title: "Cargos" }

export default function Page() {
  return <TelaCargos />
}
