import { mensagemErro } from "@/features/autenticacao/provedor-autenticacao"
import {
  formatarData,
  formatarDataHora,
  formatarMoeda,
  formatarQuantidade,
} from "@/lib/formatacao"
import { filtrarVendasPorProduto } from "./regras"
import type { DefinicaoRelatorio } from "./tipos"

// A API de estoque entrega no máximo 100 linhas por página.
const LIMITE_PAGINA = 100
// Teto de segurança para não carregar o banco inteiro no navegador.
const MAX_PAGINAS_ESTOQUE = 50
// A listagem de vendas devolve no máximo 200 registros.
const LIMITE_VENDAS = 200

export type LinhaEstoque = {
  localEstoque: { id: number; nome: string }
  produto: { id: number; codigo: string; nome: string; unidade: string }
  quantidadeFisica: string
  quantidadeReservada: string
  quantidadeDisponivel: string
  atualizadoEm: string
}

type RespostaEstoque = {
  dados: LinhaEstoque[]
  paginacao: { totalPaginas: number; totalRegistros: number }
}

export type LinhaVenda = {
  id: number
  numero: string
  data: string
  cliente: string | null
  pedido: string
  status: string
  subtotal: string
  desconto: string
  frete: string
  acrescimo: string
  total: string
  items: { idProduto: number }[]
}

const rotuloStatusVenda: Record<string, string> = {
  RASCUNHO: "Rascunho",
  CONFIRMADA: "Confirmada",
  SEPARACAO: "Em separação",
  FATURADA: "Faturada",
  ENVIADA: "Enviada",
  ENTREGUE: "Entregue",
  CANCELADA: "Cancelada",
}

async function lerJson<T>(resposta: Response) {
  if (!resposta.ok) throw new Error(await mensagemErro(resposta))
  return (await resposta.json()) as T
}

export const relatorioEstoque: DefinicaoRelatorio<LinhaEstoque> = {
  id: "estoque",
  titulo: "Relatório de estoque",
  descricao:
    "Saldo atual por local e produto. É uma foto do momento da consulta, por isso não tem filtro de período.",
  filtros: ["produto", "setor", "busca"],
  colunas: [
    { chave: "local", titulo: "Local", texto: (l) => l.localEstoque.nome },
    { chave: "codigo", titulo: "Código", texto: (l) => l.produto.codigo },
    { chave: "produto", titulo: "Produto", texto: (l) => l.produto.nome },
    { chave: "unidade", titulo: "Un.", texto: (l) => l.produto.unidade },
    {
      chave: "fisica",
      titulo: "Físico",
      texto: (l) => formatarQuantidade(l.quantidadeFisica),
      alinhamento: "direita",
    },
    {
      chave: "reservada",
      titulo: "Reservado",
      texto: (l) => formatarQuantidade(l.quantidadeReservada),
      alinhamento: "direita",
    },
    {
      chave: "disponivel",
      titulo: "Disponível",
      texto: (l) => formatarQuantidade(l.quantidadeDisponivel),
      alinhamento: "direita",
    },
    {
      chave: "atualizado",
      titulo: "Atualizado em",
      texto: (l) => formatarDataHora(new Date(l.atualizadoEm)),
    },
  ],
  async buscar({ requisitar, filtros, signal }) {
    const linhas: LinhaEstoque[] = []
    let totalPaginas = 1
    let pagina = 1
    do {
      const parametros = new URLSearchParams({
        pagina: String(pagina),
        limite: String(LIMITE_PAGINA),
        ordenar_por: "produto",
      })
      if (filtros.idProduto) parametros.set("id_produto", filtros.idProduto)
      if (filtros.idSetor) parametros.set("id_setor", filtros.idSetor)
      if (filtros.busca.trim()) parametros.set("busca", filtros.busca.trim())
      const corpo = await lerJson<RespostaEstoque>(
        await requisitar(`/api/relatorios/estoque/produtos?${parametros}`, {
          signal,
        }),
      )
      linhas.push(...corpo.dados)
      totalPaginas = corpo.paginacao.totalPaginas
      pagina += 1
    } while (pagina <= Math.min(totalPaginas, MAX_PAGINAS_ESTOQUE))
    return { linhas, truncado: totalPaginas > MAX_PAGINAS_ESTOQUE }
  },
}

export const relatorioVendas: DefinicaoRelatorio<LinhaVenda> = {
  id: "vendas",
  titulo: "Relatório de vendas",
  descricao: "Vendas da empresa no período, com valores e situação.",
  filtros: ["periodo", "produto", "busca"],
  colunas: [
    { chave: "numero", titulo: "Número", texto: (v) => v.numero },
    {
      chave: "data",
      titulo: "Data",
      texto: (v) => formatarData(new Date(v.data)),
    },
    {
      chave: "cliente",
      titulo: "Cliente",
      texto: (v) => v.cliente ?? "Consumidor final",
    },
    { chave: "pedido", titulo: "Pedido", texto: (v) => v.pedido },
    {
      chave: "status",
      titulo: "Status",
      texto: (v) => rotuloStatusVenda[v.status] ?? v.status,
    },
    {
      chave: "subtotal",
      titulo: "Subtotal",
      texto: (v) => formatarMoeda(v.subtotal),
      alinhamento: "direita",
    },
    {
      chave: "desconto",
      titulo: "Desconto",
      texto: (v) => formatarMoeda(v.desconto),
      alinhamento: "direita",
    },
    {
      chave: "frete",
      titulo: "Frete",
      texto: (v) => formatarMoeda(v.frete),
      alinhamento: "direita",
    },
    {
      chave: "acrescimo",
      titulo: "Acréscimo",
      texto: (v) => formatarMoeda(v.acrescimo),
      alinhamento: "direita",
    },
    {
      chave: "total",
      titulo: "Total",
      texto: (v) => formatarMoeda(v.total),
      alinhamento: "direita",
    },
  ],
  async buscar({ requisitar, filtros, signal }) {
    const parametros = new URLSearchParams()
    if (filtros.de) parametros.set("de", filtros.de)
    if (filtros.ate) parametros.set("ate", filtros.ate)
    if (filtros.busca.trim()) parametros.set("busca", filtros.busca.trim())
    const consulta = parametros.toString()
    const corpo = await lerJson<{ dados: LinhaVenda[] }>(
      await requisitar(`/api/vendas${consulta ? `?${consulta}` : ""}`, {
        signal,
      }),
    )
    return {
      // O filtro de produto é aplicado aqui porque a API lista os itens de cada venda.
      linhas: filtrarVendasPorProduto(corpo.dados, filtros.idProduto),
      truncado: corpo.dados.length >= LIMITE_VENDAS,
    }
  },
}
