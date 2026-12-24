"use client"

import { Printer } from "lucide-react"
import { Button } from "@/components/ui/button"

export function Imprimir() {
  return (
    <Button
      className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:outline-solid"
      onClick={() => window.print()}
    >
      <Printer aria-hidden="true" /> Imprimir
    </Button>
  )
}
