import Link from "next/link"
import { Factory } from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { formatarData } from "@/lib/formatacao"
import { Imprimir } from "./imprimir"

type DocumentoProps = {
  titulo: string
  descricao: string
  children: React.ReactNode
}

export function Documento({ titulo, descricao, children }: DocumentoProps) {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-7 px-5 py-8 sm:px-10 print:max-w-none print:bg-background print:p-0 print:text-foreground print:[--background:white] print:[--foreground:black] print:[--muted-foreground:black]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Factory aria-hidden="true" className="size-5" /> ERP Goia
        </span>
        <div className="flex items-center gap-3 print:hidden">
          <Imprimir />
          <ThemeToggle />
        </div>
      </header>
      <article className="space-y-6 leading-relaxed [&_h2]:mb-1 [&_h2]:break-after-avoid [&_h2]:text-lg [&_h2]:font-semibold [&_p+p]:mt-2">
        <PageHeader titulo={titulo} descricao={descricao} />
        <p className="border-y py-3 text-sm">
          Versão 1.0 · Atualizado em{" "}
          <time dateTime="2026-12-23">
            {formatarData(new Date("2026-12-23T12:00:00Z"))}
          </time>
        </p>
        {children}
      </article>
      <p className="text-sm print:hidden">
        Se abriu este documento em outra aba, feche-a para voltar de onde parou.
      </p>
      <nav
        aria-label="Navegação"
        className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-4 text-sm font-medium underline underline-offset-4 print:hidden [&_a]:py-2 [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-offset-2"
      >
        <Link href="/login" prefetch={false}>
          Voltar ao login
        </Link>
        <Link href="/privacidade">Privacidade</Link>
        <Link href="/termos">Termos de uso</Link>
      </nav>
    </main>
  )
}
