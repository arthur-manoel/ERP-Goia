import type { Compra, CompraDetalhe, Lista } from "@/features/compras/tipos"
import { deMilesimos, paraMilesimos } from "@/features/estoque-minimo/regras"
import { formatarMoeda, formatarQuantidade } from "@/lib/formatacao"
import { conferirAcessoRelatorios, lerJson } from "./requisicoes"
import type { DefinicaoRelatorio } from "./tipos"

type Quantidades = { comprada: bigint; pendente: bigint }
type Fornecedor = {
  nome: string
  compras: number
  pendentes: number
  valor: bigint
  unidades: Map<string, Quantidades>
}

// Cada compra exige uma consulta de detalhe. O teto preserva a cota de leitura.
const limite = 50

function agruparCompras(compras: CompraDetalhe[]) {
  const fornecedores = new Map<number, Fornecedor>()
  for (const compra of compras) {
    const { id, nome } = compra.fornecedor
    const grupo = fornecedores.get(id) ?? {
      nome,
      compras: 0,
      pendentes: 0,
      valor: BigInt(0),
      unidades: new Map<string, Quantidades>(),
    }
    grupo.compras++
    grupo.valor += paraMilesimos(compra.valorTotal)
    if (compra.recebimento !== "TOTAL") grupo.pendentes++

    for (const item of compra.itens) {
      const unidade = item.unidade
      const quantidade = paraMilesimos(item.quantidade)
      const recebido = paraMilesimos(item.quantidadeRecebida)
      const pendente = quantidade > recebido ? quantidade - recebido : BigInt(0)
      const totais = grupo.unidades.get(unidade) ?? {
        comprada: BigInt(0),
        pendente: BigInt(0),
      }
      totais.comprada += quantidade
      totais.pendente += pendente
      grupo.unidades.set(unidade, totais)
    }
    fornecedores.set(id, grupo)
  }
  return [...fornecedores.values()].sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR"),
  )
}

function porUnidade(grupo: Fornecedor, campo: keyof Quantidades) {
  return [...grupo.unidades.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(
      ([unidade, valores]) =>
        `${formatarQuantidade(deMilesimos(valores[campo]))} ${unidade}`,
    )
    .join(" · ")
}

export const relatorioComprasFornecedor: DefinicaoRelatorio<Fornecedor> = {
  id: "compras-fornecedor",
  titulo: "Relatório de compras por fornecedor",
  descricao:
    "Compras emitidas e entregues por data de emissão. Os saldos de recebimento são atuais. A API não fornece a data de entrega prometida.",
  filtros: ["periodo", "busca"],
  rotuloBusca: "Fornecedor ou compra",
  colunas: [
    { chave: "fornecedor", titulo: "Fornecedor", texto: (l) => l.nome },
    {
      chave: "compras",
      titulo: "Compras",
      texto: (l) => String(l.compras),
      alinhamento: "direita",
    },
    {
      chave: "valor",
      titulo: "Valor comprado",
      texto: (l) => formatarMoeda(deMilesimos(l.valor)),
      alinhamento: "direita",
    },
    {
      chave: "quantidade",
      titulo: "Quantidade comprada",
      texto: (l) => porUnidade(l, "comprada") || "—",
    },
    {
      chave: "pendentes",
      titulo: "Compras com pendência",
      texto: (l) => String(l.pendentes),
      alinhamento: "direita",
    },
    {
      chave: "saldo",
      titulo: "Quantidade pendente",
      texto: (l) => porUnidade(l, "pendente") || "—",
    },
    { chave: "prazo", titulo: "Prazo cumprido", texto: () => "Indisponível" },
  ],
  async buscar({ requisitar, filtros, signal }) {
    await conferirAcessoRelatorios(requisitar, signal)
    const query = new URLSearchParams({ pagina: "1", limite: String(limite) })
    if (filtros.de) query.set("de", filtros.de)
    if (filtros.ate) query.set("ate", filtros.ate)
    if (filtros.busca.trim()) query.set("busca", filtros.busca.trim())

    const listas = await Promise.all(
      (["EMITIDA", "ENTREGUE"] as const).map(async (status) =>
        lerJson<Lista<"compras", Compra, unknown>>(
          await requisitar(`/api/compras/compras?${query}&status=${status}`, {
            signal,
          }),
        ),
      ),
    )
    const selecionadas = [
      ...new Map(
        listas.flatMap((l) =>
          l.compras.map((compra) => [compra.id, compra] as const),
        ),
      ).values(),
    ].sort((a, b) => b.dataEmissao.localeCompare(a.dataEmissao) || b.id - a.id)
    const detalhes: CompraDetalhe[] = []
    for (let i = 0; i < Math.min(selecionadas.length, limite); i += 5) {
      signal.throwIfAborted()
      detalhes.push(
        ...(await Promise.all(
          selecionadas.slice(i, Math.min(i + 5, limite)).map(async ({ id }) => {
            const { compra } = await lerJson<{ compra: CompraDetalhe }>(
              await requisitar(`/api/compras/compras/${id}`, { signal }),
            )
            return compra
          }),
        )),
      )
    }
    return {
      linhas: agruparCompras(
        detalhes.filter(
          (c) => c.status === "EMITIDA" || c.status === "ENTREGUE",
        ),
      ),
      truncado:
        selecionadas.length > limite ||
        listas.some((l) => l.paginacao.totalPaginas > 1),
    }
  },
}
