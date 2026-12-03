import "server-only"
import { Prisma } from "@/generated/prisma/client"
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/errors"
import { prisma } from "@/lib/prisma"
import { movimentarNaTransacao } from "@/modules/movimentacoes-estoque/movimentacoes-estoque.repository"
import { parcelar } from "@/modules/pedido-recebiveis/recebiveis.calculo"
import { consultarOpcoes } from "@/modules/pedidos/pedidos.opcoes"
import { conferirAcessoRecebimento } from "@/modules/recebimentos/recebimentos.authorization"
import { formasRecebimento } from "@/modules/recebimentos/recebimentos.schema"
import { registrarRecebimentoNaTransacao } from "@/modules/recebimentos/recebimentos.service"
import {
  auditar,
  chaveMovimento,
  conferir,
  executar,
  type Tx,
} from "@/modules/reservas/operacoes"
import { posicao } from "@/modules/reservas/reservas.service"
import type { ContextoVenda } from "./vendas.authorization"
import type { ConfirmarBalcao } from "./vendas.balcao.schema"
import { buscarVenda, validarEditavel, validarVinculos } from "./vendas.service"

const diaCivil = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

const categoriaReceita = {
  status: "ATIVA",
  tipo: { in: ["RECEITA", "AMBOS"] },
} satisfies Prisma.categoria_financeiraWhereInput

export async function opcoesBalcao(
  ctx: ContextoVenda,
  busca: string,
  financeiro: boolean,
  buscaCliente: string,
  produtoIds?: number[],
) {
  if (financeiro) await conferirAcessoRecebimento(prisma, ctx, false)
  const [catalogo, locais, categorias, contas, condicoes] = await Promise.all([
    consultarOpcoes(ctx, busca, buscaCliente, produtoIds),
    prisma.locais_estoque.findMany({
      where: { id_empresa: ctx.idEmpresa, status: "ATIVO" },
      select: { id: true, nome: true },
      orderBy: { nome: "asc" },
    }),
    financeiro
      ? prisma.categoria_financeira.findMany({
          where: { id_empresa: ctx.idEmpresa, ...categoriaReceita },
          select: { id: true, nome: true },
          orderBy: { nome: "asc" },
        })
      : [],
    financeiro
      ? prisma.contas_bancarias.findMany({
          where: { id_empresa: ctx.idEmpresa, status: "ATIVA" },
          select: { id: true, nome: true },
          orderBy: { nome: "asc" },
        })
      : [],
    financeiro
      ? prisma.condicoes_pagamento.findMany({
          where: {
            id_empresa: ctx.idEmpresa,
            status: "ATIVA",
            permite_credito: true,
            desconto_percentual: 0,
          },
          select: {
            id: true,
            nome: true,
            numero_parcelas: true,
            intervalo_dias: true,
          },
          orderBy: { nome: "asc" },
        })
      : [],
  ])
  return {
    ...catalogo,
    locais,
    categorias,
    contas,
    condicoes,
    formas: formasRecebimento,
    hoje: diaCivil.format(new Date()),
  }
}

export async function disponibilidadeBalcao(
  ctx: ContextoVenda,
  produto: number,
  local: number,
  variacao?: number,
) {
  return prisma.$transaction(async (tx) => {
    await conferir(tx, ctx, [["ESTOQUE", "ler"]])
    const { row, grade, disponivel } = await posicao(
      tx,
      ctx,
      produto,
      local,
      variacao,
    )
    const reservada =
      grade?.quantidade_reservada ??
      row.quantidade_reservada.minus(
        row.estoque_variacao.reduce(
          (s, item) => s.plus(item.quantidade_reservada),
          new Prisma.Decimal(0),
        ),
      )
    return {
      fisica: disponivel.plus(reservada).toFixed(3),
      reservada: reservada.toFixed(3),
      disponivel: disponivel.toFixed(3),
    }
  })
}

async function criarRecebiveis(
  tx: Tx,
  ctx: ContextoVenda,
  venda: Awaited<ReturnType<typeof buscarVenda>>,
  input: ConfirmarBalcao,
  chave: string,
  agora: Date,
) {
  const hoje = diaCivil.format(agora)
  const recebido = input.pagamentos.reduce(
    (total, pagamento) => total.plus(pagamento.valor),
    new Prisma.Decimal(0),
  )
  const saldo = venda.valor_total.minus(recebido)
  if (saldo.lt(0))
    throw new ValidationError(
      "O valor informado supera o total. Registre somente o valor recebido pela venda.",
    )
  if (saldo.gt(0) && !venda.id_cliente)
    throw new ValidationError("Selecione um cliente para vender a prazo.")
  if (saldo.gt(0) !== Boolean(input.prazo))
    throw new ValidationError(
      saldo.gt(0)
        ? "Informe como será pago o valor restante."
        : "Remova o parcelamento. A venda está quitada.",
    )

  const categoria = await tx.categoria_financeira.findFirst({
    where: {
      id: input.idCategoria,
      id_empresa: ctx.idEmpresa,
      ...categoriaReceita,
    },
    select: { id: true },
  })
  if (!categoria)
    throw new NotFoundError("Selecione uma categoria de receita ativa.")
  const prazo = input.prazo
  const condicao =
    prazo &&
    (await tx.condicoes_pagamento.findFirst({
      where: {
        id: prazo.idCondicao,
        id_empresa: ctx.idEmpresa,
        status: "ATIVA",
        permite_credito: true,
        desconto_percentual: 0,
      },
    }))
  if (
    prazo &&
    (!condicao ||
      condicao.numero_parcelas !== prazo.vencimentos.length ||
      (condicao.numero_parcelas > 1 && !condicao.permite_parcelamento))
  )
    throw new ValidationError(
      "Selecione uma condição ativa compatível com as parcelas.",
    )
  if (prazo && condicao) {
    let anterior = hoje
    for (const [indice, vencimento] of prazo.vencimentos.entries()) {
      const minimo = new Date(`${anterior}T12:00:00Z`)
      minimo.setUTCDate(
        minimo.getUTCDate() +
          (indice ? Math.max(1, condicao.intervalo_dias) : 0),
      )
      if (vencimento < minimo.toISOString().slice(0, 10))
        throw new ValidationError(
          "Confira a ordem e o intervalo dos vencimentos.",
        )
      anterior = vencimento
    }
  }

  const parcelas = prazo ? parcelar(saldo, prazo.vencimentos) : []
  const titulos = [
    ...(recebido.gt(0) ? [{ valor: recebido, vencimento: hoje }] : []),
    ...parcelas,
  ]
  for (const [indice, parcela] of titulos.entries()) {
    const titulo = await tx.contas_receber.create({
      data: {
        id_empresa: ctx.idEmpresa,
        id_venda: venda.id,
        id_categoria: categoria.id,
        descricao: `Venda da loja ${venda.numero}`,
        numero_parcela: indice + 1,
        total_parcelas: titulos.length,
        data_lancamento: agora,
        data_vencimento: new Date(`${parcela.vencimento}T00:00:00Z`),
        valor_original: parcela.valor,
        valor_final: parcela.valor,
        saldo: parcela.valor,
      },
    })
    await auditar(tx, ctx, "contas_receber", titulo.id, null, titulo)
    if (indice === 0) {
      for (const [ordem, pagamento] of input.pagamentos.entries())
        await registrarRecebimentoNaTransacao(
          tx,
          ctx,
          titulo.id,
          chaveMovimento(`BALCAO:${ordem}`, chave),
          { ...pagamento, data: hoje },
        )
    }
  }
  return {
    saldo,
    recebido,
    idCondicao: condicao ? condicao.id : null,
    parcelas: parcelas.length,
  }
}

export async function confirmarBalcao(
  ctx: ContextoVenda,
  id: number,
  chave: string,
  input: ConfirmarBalcao,
) {
  return executar(
    ctx,
    chave,
    "CONFIRMAR_VENDA_BALCAO",
    { id, ...input },
    [["VENDAS", "editar"]],
    async (tx) => {
      const venda = await buscarVenda(tx, ctx, id)
      if (venda.id_pedido_cliente !== null || venda.canal_venda !== "BALCAO")
        throw new ConflictError("Acompanhe esta venda pelo fluxo de origem.")
      if (
        venda.status !== "RASCUNHO" ||
        venda.data_atualizacao.toISOString() !== input.versao
      )
        throw new ConflictError(
          "A venda foi alterada ou concluída. Consulte o histórico antes de tentar novamente.",
        )
      await validarEditavel(tx, venda)
      await validarVinculos(tx, ctx, venda.id_cliente, null)
      if (venda.valor_total.lte(0) || venda.item_venda.length === 0)
        throw new ValidationError(
          "Inclua produtos. O total da venda deve ser maior que zero.",
        )

      const local = await tx.locais_estoque.findFirst({
        where: {
          id: input.idLocal,
          id_empresa: ctx.idEmpresa,
          status: "ATIVO",
        },
        select: { id: true },
      })
      if (!local)
        throw new NotFoundError("Selecione um local ativo da empresa.")
      const agora = new Date()
      const itensSemEstoque: number[] = []
      for (const item of [...venda.item_venda].sort(
        (a, b) => a.id_produto - b.id_produto || a.id - b.id,
      )) {
        const produto = await tx.produto_empresa.findFirst({
          where: {
            id_empresa: ctx.idEmpresa,
            id_produto: item.id_produto,
            status: "ATIVO",
            produtos: { status: "ATIVO", permite_venda: true },
          },
          select: {
            id_cor: true,
            id_tamanho: true,
            produtos: { select: { controla_estoque: true } },
          },
        })
        if (!produto)
          throw new ConflictError(
            `O produto ${item.produtos.nome} não está habilitado para venda.`,
          )
        const grade = item.produtos.produto_variacoes.filter(
          (v) => v.id_empresa === ctx.idEmpresa,
        )
        const variacao =
          item.id_cor !== null || item.id_tamanho !== null
            ? grade.find(
                (v) =>
                  v.id_cor === item.id_cor && v.id_tamanho === item.id_tamanho,
              )
            : undefined
        if (
          !variacao &&
          (grade.some((v) => v.id_cor !== null || v.id_tamanho !== null) ||
            item.id_cor !== produto.id_cor ||
            item.id_tamanho !== produto.id_tamanho)
        )
          throw new ConflictError(
            `Confira a variação de ${item.produtos.nome}.`,
          )
        if (variacao) {
          const ativa = await tx.produto_variacoes.findFirst({
            where: {
              id: variacao.id,
              status: "ATIVO",
              AND: [
                {
                  OR: [
                    { id_cor: null },
                    {
                      cores: {
                        status: "ATIVA",
                        OR: [
                          { id_empresa: ctx.idEmpresa },
                          { id_empresa: null },
                        ],
                      },
                    },
                  ],
                },
                {
                  OR: [
                    { id_tamanho: null },
                    {
                      tamanhos: { status: "ATIVO", id_empresa: ctx.idEmpresa },
                    },
                  ],
                },
              ],
            },
            select: { id: true },
          })
          if (!ativa)
            throw new ConflictError(
              `A variação de ${item.produtos.nome} está inativa.`,
            )
        }
        if (!produto.produtos.controla_estoque) {
          itensSemEstoque.push(item.id)
          continue
        }
        const origem = await posicao(
          tx,
          ctx,
          item.id_produto,
          local.id,
          variacao?.id,
        )
        if (origem.disponivel.lt(item.quantidade))
          throw new ConflictError(
            `Estoque disponível insuficiente para ${item.produtos.nome} no local selecionado.`,
          )
        await movimentarNaTransacao(
          tx,
          ctx,
          {
            idProduto: item.id_produto,
            idVariacao: variacao?.id,
            idLocalEstoque: local.id,
            idSetor: origem.row.id_setor,
            quantidade: item.quantidade.toFixed(3),
            observacao: `Venda da loja ${venda.numero}`,
          },
          "saida",
          {
            tipo: "SAIDA_VENDA",
            nome: "VENDA_BALCAO_ITEM",
            id: item.id,
            chave: chaveMovimento("VENDA_BALCAO", String(item.id)),
          },
        )
      }
      const financeiro = await criarRecebiveis(
        tx,
        ctx,
        venda,
        input,
        chave,
        agora,
      )
      const statusFinanceiro = financeiro.saldo.isZero()
        ? "PAGA"
        : financeiro.recebido.gt(0)
          ? "PARCIALMENTE_PAGA"
          : "FATURADA"
      await tx.venda.update({
        where: { id_empresa_id: { id_empresa: ctx.idEmpresa, id } },
        data: {
          status: "ENTREGUE",
          status_financeiro: statusFinanceiro,
          data_entrega: agora,
          data_venda: agora,
          id_condicao_pagamento: financeiro.idCondicao,
          historico_status: {
            create: {
              id_usuario_empresa: ctx.idUsuarioEmpresa,
              status_anterior: "RASCUNHO",
              status_novo: "ENTREGUE",
              observacao: "Venda da loja concluída.",
              data_evento: agora,
            },
          },
        },
      })
      const resultado = {
        id,
        numero: venda.numero,
        total: venda.valor_total.toFixed(2),
        recebido: financeiro.recebido.toFixed(2),
        saldo: financeiro.saldo.toFixed(2),
        parcelas: financeiro.parcelas,
        statusFinanceiro,
        idLocal: local.id,
        itensSemEstoque,
      }
      await auditar(tx, ctx, "venda", id, { status: venda.status }, resultado)
      return resultado
    },
    {
      validar: async (tx) => {
        await conferir(tx, ctx, [
          ["FINANCEIRO", "criar"],
          ["ESTOQUE", "ler"],
          ["ESTOQUE", "editar"],
        ])
        await conferirAcessoRecebimento(tx, ctx, input.pagamentos.length > 0)
      },
    },
  )
}

export async function resolverTentativa(ctx: ContextoVenda, chave: string) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM empresas WHERE id = ${ctx.idEmpresa} FOR UPDATE`
      await conferir(tx, ctx, [["VENDAS", "ler"]])
      const anterior = await tx.operacao_erp.findUnique({
        where: { id_empresa_chave: { id_empresa: ctx.idEmpresa, chave } },
      })
      if (anterior) {
        if (
          anterior.id_usuario !== ctx.idUsuario ||
          ![
            "RASCUNHO_BALCAO",
            "CONFIRMAR_VENDA_BALCAO",
            "ENCERRAR_TENTATIVA_BALCAO",
          ].includes(anterior.tipo)
        )
          throw new ConflictError(
            "A chave não pertence a uma tentativa recuperável nesta empresa.",
          )
        return { tipo: anterior.tipo, resultado: anterior.resultado }
      }
      // O mesmo bloqueio usado pela escrita serializa a desistência. Uma
      // requisição em atraso encontra a chave encerrada e não cria outra venda.
      const tipo = "ENCERRAR_TENTATIVA_BALCAO"
      await tx.operacao_erp.create({
        data: {
          id_empresa: ctx.idEmpresa,
          id_usuario: ctx.idUsuario,
          chave,
          tipo,
          hash: "0".repeat(64),
          resultado: { encerrada: true },
        },
      })
      return { tipo, resultado: { encerrada: true } }
    },
    { isolationLevel: "Serializable" },
  )
}
