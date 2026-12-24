import Link from "next/link"

export function AvisoCliente() {
  return (
    <Link
      href="/privacidade"
      target="_blank"
      rel="noopener noreferrer"
      prefetch={false}
      className="block w-fit text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      Aviso de privacidade para o cliente (abre em nova aba)
    </Link>
  )
}
