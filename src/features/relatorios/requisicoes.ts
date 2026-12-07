import { mensagemErro } from "@/features/autenticacao/provedor-autenticacao"
import type { Requisitar } from "./tipos"

export async function lerJson<T>(resposta: Response) {
  if (!resposta.ok) throw new Error(await mensagemErro(resposta))
  return (await resposta.json()) as T
}

// A rota de relatório de estoque é a entrada existente que valida RELATORIOS
// na empresa ativa. As consultas específicas ainda validam seu próprio domínio.
export async function conferirAcessoRelatorios(
  requisitar: Requisitar,
  signal: AbortSignal,
) {
  const resposta = await requisitar(
    "/api/relatorios/estoque/produtos?limite=1",
    {
      signal,
    },
  )
  if (!resposta.ok) throw new Error(await mensagemErro(resposta))
}
