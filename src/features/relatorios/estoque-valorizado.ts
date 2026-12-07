import { paraMilesimos } from "@/features/estoque-minimo/regras"
import { formatarQuantidade } from "@/lib/formatacao"
import { relatorioEstoque, type LinhaEstoque } from "./definicoes"
import { lerJson } from "./requisicoes"
import type { DefinicaoRelatorio } from "./tipos"

type Posicao = {
  produto: { id: number }
  localEstoque: { id: number }
  setor: { nome: string }
}
type Minimo = {
  idProduto: number
  idLocalEstoque: number
  minimo: string | null
}
type Linha = LinhaEstoque & {
  setor: string
  minimo: string | null
  abaixo: boolean
}

const chave = (produto: number, local: number) => `${produto}:${local}`

export const relatorioEstoqueValorizado: DefinicaoRelatorio<Linha> = {
  ...relatorioEstoque,
  titulo: "Relatório de estoque valorizado",
  descricao:
    "Saldo atual por produto, local e setor com destaque abaixo do mínimo. A API não fornece o custo de estoque para calcular sua valorização.",
  colunas: [
    relatorioEstoque.colunas[0],
    { chave: "setor", titulo: "Setor", texto: (l) => l.setor },
    ...relatorioEstoque.colunas.slice(1, -1),
    {
      chave: "minimo",
      titulo: "Mínimo",
      texto: (l) => (l.minimo === null ? "—" : formatarQuantidade(l.minimo)),
      alinhamento: "direita",
    },
    {
      chave: "situacao",
      titulo: "Situação",
      texto: (l) =>
        l.minimo === null
          ? "Sem mínimo disponível"
          : l.abaixo
            ? "Abaixo do mínimo"
            : "Dentro do mínimo",
      destacar: (l) => l.abaixo,
    },
    { chave: "custo", titulo: "Custo unitário", texto: () => "Indisponível" },
    { chave: "valor", titulo: "Valor total", texto: () => "Indisponível" },
  ],
  async buscar(contexto) {
    const { requisitar, filtros, signal } = contexto
    const estoque = await relatorioEstoque.buscar(contexto)
    if (!estoque.linhas.length)
      return { linhas: [], truncado: estoque.truncado }

    const setores = new Map<string, string>()
    const faltantes = new Set(
      estoque.linhas.map((l) => chave(l.produto.id, l.localEstoque.id)),
    )
    const query = new URLSearchParams({ limite: "100" })
    if (filtros.idProduto) query.set("id_produto", filtros.idProduto)
    if (filtros.idSetor) query.set("id_setor", filtros.idSetor)
    if (filtros.busca.trim()) query.set("busca", filtros.busca.trim())
    const carregarSetores = async () => {
      for (let pagina = 1; pagina <= 50; pagina++) {
        const corpo = await lerJson<{
          dados: Posicao[]
          paginacao: { totalPaginas: number }
        }>(
          await requisitar(`/api/estoque?${query}&pagina=${pagina}`, {
            signal,
          }),
        )
        for (const posicao of corpo.dados) {
          const id = chave(posicao.produto.id, posicao.localEstoque.id)
          if (faltantes.delete(id)) setores.set(id, posicao.setor.nome)
        }
        if (!faltantes.size || pagina >= corpo.paginacao.totalPaginas) break
      }
    }

    const [configuracao] = await Promise.all([
      requisitar("/api/estoque-minimo", { signal }).then(
        lerJson<{ posicoes: Minimo[] }>,
      ),
      carregarSetores(),
    ])
    const minimos = new Map(
      configuracao.posicoes.map(
        (l) => [chave(l.idProduto, l.idLocalEstoque), l.minimo] as const,
      ),
    )
    return {
      truncado: estoque.truncado || faltantes.size > 0,
      linhas: estoque.linhas.map((linha) => {
        const id = chave(linha.produto.id, linha.localEstoque.id)
        const minimo = minimos.get(id) ?? null
        const saldo = linha.quantidadeFisica
        return {
          ...linha,
          setor: setores.get(id) ?? "Indisponível",
          minimo,
          abaixo:
            minimo !== null &&
            (saldo.startsWith("-") ||
              paraMilesimos(saldo) < paraMilesimos(minimo)),
        }
      }),
    }
  },
}
