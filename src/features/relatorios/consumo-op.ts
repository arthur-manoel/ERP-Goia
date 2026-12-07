import { deMilesimos, paraMilesimos } from "@/features/estoque-minimo/regras"
import { formatarQuantidade } from "@/lib/formatacao"
import { conferirAcessoRelatorios, lerJson } from "./requisicoes"
import type { DefinicaoRelatorio } from "./tipos"

type Ordem = {
  id: number
  numero: string
  ordem_producao_consumo_planejado: {
    id_materia_prima: number
    quantidade_necessaria: string
    produtos: { nome: string; unidade: string }
  }[]
  necessidade_producao: {
    id_produto: number
    quantidade_consumida: string
  }[]
}

type Insumo = {
  numero: string
  nome: string
  unidade: string
  previsto: bigint | null
  real: bigint | null
}

function calcularConsumo(ordem: Ordem) {
  const porProduto = new Map<number, Insumo>()
  for (const item of ordem.ordem_producao_consumo_planejado) {
    const atual = porProduto.get(item.id_materia_prima) ?? {
      numero: ordem.numero,
      nome: item.produtos.nome,
      unidade: item.produtos.unidade,
      previsto: BigInt(0),
      real: null,
    }
    atual.previsto =
      (atual.previsto ?? BigInt(0)) + paraMilesimos(item.quantidade_necessaria)
    porProduto.set(item.id_materia_prima, atual)
  }
  for (const item of ordem.necessidade_producao) {
    const atual = porProduto.get(item.id_produto) ?? {
      numero: ordem.numero,
      nome: `Insumo #${item.id_produto}`,
      unidade: "—",
      previsto: null,
      real: null,
    }
    atual.real = paraMilesimos(item.quantidade_consumida)
    porProduto.set(item.id_produto, atual)
  }
  return [...porProduto.values()].sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR"),
  )
}

function quantidade(valor: bigint | null) {
  if (valor === null) return "Sem registro"
  const texto = formatarQuantidade(deMilesimos(valor < 0 ? -valor : valor))
  return valor < 0 ? `-${texto}` : texto
}

export const relatorioConsumoOp: DefinicaoRelatorio<Insumo> = {
  id: "consumo-op",
  titulo: "Relatório de consumo por ordem de produção",
  descricao:
    "Compare o planejamento gravado na OP com o consumo registrado. A diferença é o real menos o previsto. A API não informa o custo do consumo.",
  filtros: ["ordem"],
  colunas: [
    { chave: "op", titulo: "Ordem de produção", texto: (l) => l.numero },
    { chave: "insumo", titulo: "Insumo", texto: (l) => l.nome },
    { chave: "unidade", titulo: "Un.", texto: (l) => l.unidade },
    {
      chave: "previsto",
      titulo: "Previsto",
      texto: (l) => quantidade(l.previsto),
      alinhamento: "direita",
    },
    {
      chave: "real",
      titulo: "Real registrado",
      texto: (l) => quantidade(l.real),
      alinhamento: "direita",
    },
    {
      chave: "diferenca",
      titulo: "Diferença",
      texto: (l) =>
        quantidade(
          l.real === null || l.previsto === null ? null : l.real - l.previsto,
        ),
      alinhamento: "direita",
    },
    { chave: "custo", titulo: "Custo do consumo", texto: () => "Indisponível" },
  ],
  async buscar({ requisitar, filtros, signal }) {
    const numero = filtros.numeroOrdem.trim()
    if (!numero) return { linhas: [], truncado: false }
    await conferirAcessoRelatorios(requisitar, signal)

    for (let page = 1; ; page++) {
      const query = new URLSearchParams({
        numero,
        page: String(page),
        limit: "100",
      })
      const { data: lista } = await lerJson<{
        data: {
          rows: { id: number; numero: string }[]
          totalPages: number
        }
      }>(await requisitar(`/api/ordem_producao?${query}`, { signal }))
      const item = lista.rows.find(
        (o) =>
          o.numero.localeCompare(numero, "pt-BR", { sensitivity: "accent" }) ===
          0,
      )
      if (item) {
        const { data: ordem } = await lerJson<{ data: Ordem }>(
          await requisitar(`/api/ordem_producao/${item.id}/operacao`, {
            signal,
          }),
        )
        return { linhas: calcularConsumo(ordem), truncado: false }
      }
      if (page >= lista.totalPages) return { linhas: [], truncado: false }
      if (page === 5)
        throw new Error("Informe o número completo da ordem de produção.")
    }
  },
}
