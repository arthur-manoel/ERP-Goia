import { ExternalLink, Factory } from "lucide-react"
import Link from "next/link"

import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card"
import { FormularioLogin } from "./formulario-login"

export function CardLogin({ retorno }: { retorno?: string }) {
  return (
    <div className="w-full max-w-md space-y-7">
      <div
        className="flex items-center justify-center gap-3"
        aria-label="ERP Goia"
      >
        <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Factory className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold">ERP Goia</p>
          <p className="text-xs text-muted-foreground">Gestão industrial</p>
        </div>
      </div>

      <Card className="gap-6 py-6 shadow-sm">
        <CardHeader>
          <h1 className="text-lg font-semibold">Acesse sua empresa</h1>
          <CardDescription>
            Entre com suas credenciais para acessar o painel.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormularioLogin retorno={retorno} />
        </CardContent>
      </Card>

      <Alert role="note">
        <AlertDescription className="text-center text-xs leading-relaxed">
          Esqueceu sua senha ou precisa de acesso? Entre em contato com o
          administrador da sua empresa.
        </AlertDescription>
      </Alert>
      <nav
        aria-label="Informações do ERP"
        className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm font-medium underline underline-offset-4 [&_a]:py-2 [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-offset-2 [&_a]:focus-visible:outline-foreground"
      >
        {[
          ["/privacidade", "Privacidade"],
          ["/termos", "Termos de uso"],
        ].map(([href, titulo]) => (
          <Link
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            prefetch={false}
            className="inline-flex items-center gap-1"
          >
            {titulo}
            <ExternalLink className="size-4" aria-hidden="true" />
            <span className="sr-only"> (abre em nova aba)</span>
          </Link>
        ))}
      </nav>
    </div>
  )
}
