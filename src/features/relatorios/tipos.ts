import type { useAutenticacao } from "@/features/autenticacao/provedor-autenticacao"

export type Requisitar = ReturnType<typeof useAutenticacao>["requisitar"]

/** Filtros que um relatório pode declarar suporte. */
export type FiltroId = "periodo" | "produto" | "setor" | "busca" | "ordem"

export type ValoresFiltros = {
  de: string
  ate: string
  idProduto: string
  idSetor: string
  busca: string
  numeroOrdem: string
}

export const filtrosVazios: ValoresFiltros = {
  de: "",
  ate: "",
  idProduto: "",
  idSetor: "",
  busca: "",
  numeroOrdem: "",
}

export type Coluna<T> = {
  chave: string
  titulo: string
  /** Texto já formatado: é o mesmo que aparece na tela, no CSV e no PDF. */
  texto: (linha: T) => string
  alinhamento?: "esquerda" | "direita"
  destacar?: (linha: T) => boolean
}

export type ResultadoBusca<T> = {
  linhas: T[]
  /** true quando existem mais registros do que o relatório consegue trazer. */
  truncado: boolean
}

export type DefinicaoRelatorio<T> = {
  id: string
  titulo: string
  descricao: string
  filtros: FiltroId[]
  rotuloBusca?: string
  colunas: Coluna<T>[]
  buscar: (contexto: {
    requisitar: Requisitar
    filtros: ValoresFiltros
    signal: AbortSignal
  }) => Promise<ResultadoBusca<T>>
}

export type OpcaoFiltro = { value: string; label: string }
