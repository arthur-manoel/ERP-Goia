"use client"

import { ThemeProvider } from "next-themes"
import { usePathname } from "next/navigation"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ProvedorAutenticacao } from "@/features/autenticacao/provedor-autenticacao"

export function Providers({ children }: { children: React.ReactNode }) {
  const caminho = usePathname()
  // A leitura pública não deve renovar cookies nem carregar vínculos do funcionário.
  const avisoPublico = caminho === "/privacidade" || caminho === "/termos"
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <TooltipProvider>
        {avisoPublico ? (
          children
        ) : (
          <ProvedorAutenticacao>{children}</ProvedorAutenticacao>
        )}
        <Toaster richColors closeButton />
      </TooltipProvider>
    </ThemeProvider>
  )
}
