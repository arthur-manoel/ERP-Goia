import "server-only"
import { createHash } from "node:crypto"
import { Prisma } from "@/generated/prisma/client"
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/errors"
import type { Contexto, Tx } from "@/modules/reservas/operacoes"
import { recebidoValido } from "@/modules/recebimentos/recebimentos.service"
import { calcularCobranca } from "@/modules/recebimentos/recebimentos.saldo"
import { evento } from "@/modules/notificacoes/notificacoes.service"
import { auditar } from "./cancelamentos.auditoria"
import { apurarPrazo, ratearPedido } from "./cancelamentos.calculo"
import { acesso, exigir } from "./cancelamentos.authorization"
import { ReavaliacaoNecessaria } from "./cancelamentos.execucao"

type Escolha = { idItem: number; quantidade: string }
type Solicitacao = { motivo: string; hashEstado: string; itens?: Escolha[] }
type Cancelamento = Prisma.pedido_cancelamentoGetPayload<object>
const zero = () => new Prisma.Decimal(0)

export async function prepararBalcao(
  tx: Tx,
  ctx: Contexto,
  id: number,
  escolhas?: Escolha[],
) {
  const venda = await tx.venda.findFirst({
    where: { id, id_empresa: ctx.idEmpresa },
    include: {
      item_venda: {
        orderBy: { id: "asc" },
        include: {
          produtos: {
            select: { nome: true, unidade: true, controla_estoque: true },
          },
        },
      },
      contas_receber: { orderBy: [{ numero_parcela: "desc" }, { id: "desc" }] },
    },
  })
  if (!venda) throw new NotFoundError("Venda não encontrada na empresa ativa.")
  if (venda.id_pedido_cliente || venda.canal_venda !== "BALCAO")
    throw new ConflictError("Use o cancelamento do pedido de origem.")
  if (venda.status === "RASCUNHO" || venda.status === "CANCELADA")
    throw new ConflictError(
      "A venda não está disponível para solicitação de cancelamento.",
    )

  const anteriores = await tx.pedido_cancelamento.findMany({
    where: {
      id_venda: venda.id,
      id_empresa: ctx.idEmpresa,
      executado_em: { not: null },
    },
    select: { plano_efeitos: true },
    orderBy: { id: "asc" },
  })
  const quantidades = new Map<number, Prisma.Decimal>()
  for (const anterior of anteriores) {
    const plano = anterior.plano_efeitos as unknown as { itens: Escolha[] }
    for (const item of plano.itens)
      quantidades.set(
        item.idItem,
        (quantidades.get(item.idItem) ?? zero()).plus(item.quantidade),
      )
  }
  const ids = venda.item_venda.map((i) => i.id)
  const movimentos = await tx.movimentacao_estoque.findMany({
    where: {
      id_empresa: ctx.idEmpresa,
      origem_tipo: "VENDA_BALCAO_ITEM",
      origem_id: { in: ids },
      tipo: "SAIDA_VENDA",
    },
    include: { kardex: { select: { id: true } } },
    orderBy: { id: "asc" },
  })
  const itensDisponiveis = venda.item_venda.map((item) => ({
    idItem: item.id,
    produto: item.produtos.nome,
    unidade: item.produtos.unidade,
    quantidade: item.quantidade,
    disponivel: item.quantidade.minus(quantidades.get(item.id) ?? zero()),
  }))
  const selecao =
    escolhas ??
    itensDisponiveis
      .filter((i) => i.disponivel.gt(0))
      .map((i) => ({ idItem: i.idItem, quantidade: i.disponivel.toFixed(3) }))
  if (
    !selecao.length ||
    new Set(selecao.map((i) => i.idItem)).size !== selecao.length
  )
    throw new ValidationError(
      "Selecione pelo menos um item e não repita o mesmo item.",
    )

  const rateio = ratearPedido(venda.valor_total, venda.item_venda)
  const verificadas = await Promise.all(
    venda.contas_receber.map(async (titulo) => {
      try {
        return { titulo, atual: await recebidoValido(tx, titulo) }
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e
        return null
      }
    }),
  )
  const parcelas = verificadas.filter((p) => p !== null)
  const financeiroCompleto =
    parcelas.length === venda.contas_receber.length &&
    venda.valor_total.gt(0) &&
    venda.contas_receber.length > 0 &&
    venda.contas_receber
      .reduce((s, t) => s.plus(t.valor_final), zero())
      .eq(venda.valor_total)
  const auditoria = await tx.auditoria.findMany({
    where: {
      id_empresa: ctx.idEmpresa,
      tabela: "venda",
      id_registro: id,
      acao: "UPDATE",
    },
    select: { dados_novos: true },
  })
  const semEstoque = auditoria.flatMap(({ dados_novos }) => {
    if (!dados_novos) return []
    try {
      const registro = JSON.parse(dados_novos) as { itensSemEstoque?: number[] }
      return Array.isArray(registro.itensSemEstoque)
        ? registro.itensSemEstoque
        : []
    } catch {
      return []
    }
  })
  const fisicoCompleto = venda.item_venda.every((item) => {
    const encontrados = movimentos.filter((m) => m.origem_id === item.id)
    if (!encontrados.length) return semEstoque.includes(item.id)
    const mov = encontrados[0]
    return (
      encontrados.length === 1 &&
      !!mov.kardex &&
      !!mov.id_local_estoque &&
      !!mov.id_setor &&
      mov.id_produto === item.id_produto &&
      mov.quantidade.abs().eq(item.quantidade)
    )
  })
  const prazo = apurarPrazo(venda.data_entrega, true)
  const inconsistente =
    prazo.inconsistente ||
    !financeiroCompleto ||
    !fisicoCompleto ||
    venda.status !== "ENTREGUE"
  const inteiro = (v: Prisma.Decimal) => BigInt(v.mul(1000).toFixed(0))
  let centavos = BigInt(0)
  const itens = [...selecao]
    .sort((a, b) => a.idItem - b.idItem)
    .map((linha) => {
      const item = itensDisponiveis.find((i) => i.idItem === linha.idItem)
      const q = new Prisma.Decimal(linha.quantidade)
      if (!item || q.lte(0) || q.gt(item.disponivel))
        throw new ConflictError(
          "Quantidade superior à quantidade ainda elegível para cancelamento.",
        )
      const anterior = item.quantidade.minus(item.disponivel)
      const peso = rateio.get(item.idItem)!
      centavos +=
        (peso * inteiro(anterior.plus(q))) / inteiro(item.quantidade) -
        (peso * inteiro(anterior)) / inteiro(item.quantidade)
      return {
        idItem: item.idItem,
        produto: item.produto,
        quantidade: q.toFixed(3),
        idMovimento:
          movimentos.find((m) => m.origem_id === item.idItem)?.id ?? null,
      }
    })
  const credito = new Prisma.Decimal(centavos.toString()).div(100)
  const efeitos = {
    itens,
    credito: credito.toFixed(2),
    devolucoes: itens.filter((i) => i.idMovimento !== null),
    exigeAprovacao: inconsistente || prazo.exigeAprovacao,
    referenciaInconsistente: inconsistente,
    integral: itensDisponiveis.every(
      (i) =>
        i.disponivel.isZero() ||
        itens.some(
          (e) => e.idItem === i.idItem && i.disponivel.eq(e.quantidade),
        ),
    ),
  }
  const hashEstado = createHash("sha256")
    .update(
      JSON.stringify({
        id,
        status: venda.status,
        concluida: venda.data_entrega,
        efeitos,
        parcelas: parcelas.map(({ titulo, atual }) => [
          titulo.id,
          titulo.valor_final,
          titulo.situacao,
          atual.saldo,
          atual.valor,
          atual.exigivel,
        ]),
        movimentos: movimentos.map(
          ({ id, id_variacao, id_local_estoque, id_setor }) => [
            id,
            id_variacao,
            id_local_estoque,
            id_setor,
          ],
        ),
      }),
    )
    .digest("hex")
  return {
    venda,
    itensDisponiveis,
    prazo,
    efeitos,
    hashEstado,
    credito,
    parcelas,
  }
}

export async function solicitarBalcao(
  tx: Tx,
  ctx: Contexto,
  id: number,
  input: Solicitacao,
) {
  exigir((await acesso(tx, ctx)).solicitarVenda)
  if (
    await tx.pedido_cancelamento.count({
      where: {
        id_venda: id,
        id_empresa: ctx.idEmpresa,
        status: {
          in: [
            "AGUARDANDO_APROVACAO",
            "AGUARDANDO_EXECUCAO",
            "EXECUTADA_PENDENCIAS",
            "INTERVENCAO",
          ],
        },
      },
    })
  )
    throw new ConflictError(
      "Já existe solicitação aberta para esta venda. Acompanhe a anterior antes de solicitar outra.",
    )
  const plano = await prepararBalcao(tx, ctx, id, input.itens)
  if (input.hashEstado !== plano.hashEstado)
    throw new ConflictError("A venda mudou. Atualize a prévia do cancelamento.")
  const row = await tx.pedido_cancelamento.create({
    data: {
      id_empresa: ctx.idEmpresa,
      id_venda: id,
      id_solicitante: ctx.idUsuario,
      tipo: "VENDA_BALCAO",
      motivo: input.motivo,
      status: plano.efeitos.referenciaInconsistente
        ? "INTERVENCAO"
        : plano.efeitos.exigeAprovacao
          ? "AGUARDANDO_APROVACAO"
          : "AGUARDANDO_EXECUCAO",
      exige_aprovacao: plano.efeitos.exigeAprovacao,
      referencia_inconsistente: plano.efeitos.referenciaInconsistente,
      fechado_em_referencia: plano.venda.data_entrega,
      limite_sem_aprovacao: plano.prazo.limite,
      hash_estado: plano.hashEstado,
      plano_efeitos: plano.efeitos,
      ultima_falha: plano.efeitos.referenciaInconsistente
        ? "Regularize as referências de fechamento, estoque e financeiro antes de executar."
        : null,
    },
  })
  await auditar(tx, ctx, "pedido_cancelamento", row.id, null, row)
  await evento(
    tx,
    ctx,
    row.id,
    plano.efeitos.exigeAprovacao ? "APROVACAO_PENDENTE" : "SOLICITACAO",
    plano.efeitos.exigeAprovacao ? "GERENCIA" : "SOLICITANTE",
    "Cancelamento de venda da loja",
    `Solicitação ${row.id} da venda ${plano.venda.numero}.`,
  )
  return { id: row.id, status: row.status }
}

export async function executarBalcao(
  tx: Tx,
  ctx: Contexto,
  cancelamento: Cancelamento,
) {
  const anterior = cancelamento.plano_efeitos as unknown as { itens: Escolha[] }
  const p = await prepararBalcao(
    tx,
    ctx,
    cancelamento.id_venda!,
    anterior.itens,
  )
  if (
    p.efeitos.referenciaInconsistente ||
    p.hashEstado !== cancelamento.hash_estado
  )
    throw new ReavaliacaoNecessaria(
      "A venda ou os recebimentos mudaram. Reavalie a solicitação.",
    )
  if (
    (cancelamento.exige_aprovacao || p.efeitos.exigeAprovacao) &&
    cancelamento.decisao !== "APROVADA"
  )
    throw new ReavaliacaoNecessaria(
      "O prazo de sete dias terminou. Reavalie a solicitação para encaminhar à aprovação.",
    )

  let restante = p.credito
  const creditos = new Map<
    number,
    { valor: Prisma.Decimal; saldo: Prisma.Decimal; restituir: Prisma.Decimal }
  >()
  for (const [{ titulo, atual }, somenteSaldo] of [true, false].flatMap(
    (modo) => p.parcelas.map((parcela) => [parcela, modo] as const),
  )) {
    if (restante.isZero()) break
    const limite = somenteSaldo
      ? atual.saldo
      : atual.exigivel.minus(atual.saldo)
    const valor = Prisma.Decimal.min(restante, limite)
    if (valor.lte(0)) continue
    const c = creditos.get(titulo.id) ?? {
      valor: zero(),
      saldo: zero(),
      restituir: zero(),
    }
    c.valor = c.valor.plus(valor)
    if (somenteSaldo) c.saldo = c.saldo.plus(valor)
    else c.restituir = c.restituir.plus(valor)
    creditos.set(titulo.id, c)
    restante = restante.minus(valor)
  }
  if (!restante.isZero())
    throw new ConflictError("O crédito supera os valores elegíveis da venda.")
  for (const { titulo, atual } of p.parcelas) {
    const valores = creditos.get(titulo.id)
    if (!valores) continue
    const credito = await tx.pedido_credito_receber.create({
      data: {
        id_empresa: ctx.idEmpresa,
        id_cancelamento: cancelamento.id,
        id_conta_receber: titulo.id,
        id_usuario: ctx.idUsuario,
        valor: valores.valor,
        saldo_anulado: valores.saldo,
        valor_restituir: valores.restituir,
        saldo_anterior: atual.saldo,
        situacao_anterior: titulo.situacao,
      },
    })
    const depois = calcularCobranca(
      atual.exigivel,
      atual.valor.minus(atual.restituir),
      [credito],
    )
    const alterado = await tx.contas_receber.update({
      where: { id: titulo.id, id_empresa: ctx.idEmpresa },
      data: { saldo: depois.saldo, situacao: depois.situacao },
    })
    await auditar(tx, ctx, "pedido_credito_receber", credito.id, null, credito)
    await auditar(tx, ctx, "contas_receber", titulo.id, titulo, alterado)
  }
  for (const linha of p.efeitos.devolucoes) {
    const r = await tx.pedido_devolucao_linha.create({
      data: {
        id_empresa: ctx.idEmpresa,
        id_cancelamento_venda: cancelamento.id,
        id_movimento_saida: linha.idMovimento!,
        quantidade_prevista: linha.quantidade,
      },
    })
    await auditar(tx, ctx, "pedido_devolucao_linha", r.id, null, r)
  }
  const saldo = p.parcelas.reduce(
    (s, { atual, titulo }) =>
      s.plus(atual.saldo.minus(creditos.get(titulo.id)?.saldo ?? 0)),
    zero(),
  )
  const recebido = p.parcelas.reduce(
    (s, { atual, titulo }) =>
      s.plus(
        atual.valor
          .minus(atual.restituir)
          .minus(creditos.get(titulo.id)?.restituir ?? 0),
      ),
    zero(),
  )
  const statusFinanceiro = p.efeitos.integral
    ? "CANCELADA"
    : saldo.isZero()
      ? "PAGA"
      : recebido.gt(0)
        ? "PARCIALMENTE_PAGA"
        : "FATURADA"
  const venda = await tx.venda.update({
    where: { id_empresa_id: { id_empresa: ctx.idEmpresa, id: p.venda.id } },
    data: {
      status_financeiro: statusFinanceiro,
      ...(p.efeitos.integral
        ? {
            status: "CANCELADA",
            historico_status: {
              create: {
                status_anterior: p.venda.status,
                status_novo: "CANCELADA",
                observacao: `Estorno da solicitação ${cancelamento.id} executado.`,
              },
            },
          }
        : {}),
    },
  })
  await auditar(
    tx,
    ctx,
    "venda",
    p.venda.id,
    { status: p.venda.status, financeiro: p.venda.status_financeiro },
    { status: venda.status, financeiro: statusFinanceiro },
  )
  const depois = await tx.pedido_cancelamento.update({
    where: { id: cancelamento.id },
    data: {
      executado_em: new Date(),
      status: "EXECUTADA_PENDENCIAS",
      ultima_falha: null,
    },
  })
  await auditar(
    tx,
    ctx,
    "pedido_cancelamento",
    cancelamento.id,
    cancelamento,
    depois,
  )
}
