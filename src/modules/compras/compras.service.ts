import {
  gerarPlanoCompra,
  cancelarPlanoCompra,
  prepararPlanoCompra,
} from "../../../modules/contas_pagar/plano-compra"
import { createHash, randomUUID } from "node:crypto"
import "server-only"
import { conferir, executarNaTransacao } from "@/modules/reservas/operacoes"
import { formatarDiaCivil } from "@/lib/formatacao"
import { variacaoAtivaNaEmpresa } from "@/modules/estoque/estoque.grade"
import {
  carregarFisico,
  receberFisico,
  recebidosPorItem,
} from "./compras.recebimento"
import { gravarItensNota, consultarConferencia } from "./notas.entrada"
import type { LinhaNota } from "./notas.schema"
import { Prisma } from "@/generated/prisma/client"

import {
  ComprasError,
  auditar,
  escaparLike,
  exigirFornecedor,
  exigirInsumos,
  exigirLocal,
  exigirSetor,
  fornecedorDaEmpresa,
  gravacao,
  insumoDaEmpresa,
  intervaloDatas,
  leitura,
  paginacao,
  paginar,
  proximoNumero,
  type Contexto,
  type Transaction,
} from "./compras.repository"
import {
  ObservacaoForaDoLimite,
  observacaoPedidoOrigem,
  proximoStatus,
  quantidadePendente,
  quantidadeValida,
  valorValido,
  somarValores,
  situacaoRecebimento,
  somarQuantidades,
  totalItem,
  transicoesCompra,
  transicoesNota,
  transicoesPedido,
  transicoesRequisicao,
} from "./compras.regras"
import type {
  CriarCompraInput,
  PrevisaoEntregaInput,
  CriarNotaInput,
  CriarPedidoInput,
  CriarRequisicaoInput,
  EditarNotaInput,
  EditarPedidoInput,
  EditarRequisicaoInput,
  ListarComprasInput,
  ListarNotasInput,
  ListarPedidosInput,
  ListarRequisicoesInput,
  OpcoesInput,
  PlanoCompraInput,
  ReceberCompraInput,
} from "./compras.schema"

const fx = (valor: { toFixed(casas: number): string }, casas: number) =>
  valor.toFixed(casas)
const dinheiro = (v: { toFixed(c: number): string }) => fx(v, 2)
const qtd = (v: { toFixed(c: number): string }) => fx(v, 3)
const dia = (texto: string) => new Date(`${texto}T12:00:00.000Z`)
const contar = (linhas: Array<{ status: string; _count: { _all: number } }>) =>
  Object.fromEntries(linhas.map((l) => [l.status, l._count._all]))
/**
 * Livro de recebimentos SEM alterar o banco: cada entrada gerada por um recebimento é uma linha de
 * movimentacao_estoque com origem_tipo = ORIGEM_RECEBIMENTO e origem_id = id da compra.
 * Quantidade recebida = soma dessas entradas; cada recebimento (etapa) é identificado por [rec:<chave>] na observação.
 */
const ORIGEM_RECEBIMENTO = "COMPRA_RECEBIMENTO"
const TOKEN_RECEBIMENTO = /\[rec:([A-Za-z0-9_:-]+)\]\s*$/
type Recebido = Map<number, string> // ID do item da compra → quantidade recebida

type Movimento = {
  id: number
  id_produto: number
  quantidade: { toFixed(c: number): string }
  observacao: string | null
  data_movimentacao: Date
  usuarios: { id: number; nome: string }
  produtos: { codigo: string; nome: string }
}

type SituacaoPrazoCompra =
  | "NO_PRAZO"
  | "EM_ATRASO"
  | "PENDENTE_NO_PRAZO"
  | "PENDENTE_EM_ATRASO"
  | "SEM_PREVISAO"

function situacaoPrazoCompra(
  compra: { status: string; data_entrega_prevista: Date | null },
  recebimento: "PENDENTE" | "PARCIAL" | "TOTAL",
  concluidaEm: Date | null,
): SituacaoPrazoCompra | null {
  if (compra.status === "CANCELADA" || compra.status === "RASCUNHO") return null
  if (!compra.data_entrega_prevista) return "SEM_PREVISAO"
  const prevista = formatarDiaCivil(compra.data_entrega_prevista)
  if (recebimento === "TOTAL") {
    if (!concluidaEm) return null
    return formatarDiaCivil(concluidaEm) <= prevista ? "NO_PRAZO" : "EM_ATRASO"
  }
  return formatarDiaCivil(new Date()) <= prevista
    ? "PENDENTE_NO_PRAZO"
    : "PENDENTE_EM_ATRASO"
}

/** Consulta por lote, sem agregar linhas de variações distintas do mesmo produto. */
async function recebidosPorCompra(
  tx: Transaction,
  idEmpresa: number,
  ids: number[],
) {
  const mapa = new Map<number, Recebido>()
  if (!ids.length) return mapa
  const [itens, movimentos] = await Promise.all([
    tx.compra_itens.findMany({
      where: { id_compra: { in: ids }, compras: { id_empresa: idEmpresa } },
    }),
    tx.movimentacao_estoque.findMany({
      where: {
        id_empresa: idEmpresa,
        origem_tipo: ORIGEM_RECEBIMENTO,
        origem_id: { in: ids },
        tipo: "ENTRADA_NF",
      },
      include: { compra_recebimento_linha: true, produto_variacoes: true },
    }),
  ])
  for (const id of ids)
    mapa.set(
      id,
      recebidosPorItem(
        itens.filter((i) => i.id_compra === id),
        movimentos.filter((m) => m.origem_id === id),
      ),
    )
  return mapa
}

async function ultimosRecebimentosPorCompra(
  tx: Transaction,
  idEmpresa: number,
  ids: number[],
) {
  const datas = new Map<number, Date>()
  if (!ids.length) return datas
  const movimentos = await tx.movimentacao_estoque.findMany({
    where: {
      id_empresa: idEmpresa,
      origem_tipo: ORIGEM_RECEBIMENTO,
      origem_id: { in: ids },
      tipo: "ENTRADA_NF",
    },
    orderBy: [{ data_movimentacao: "desc" }, { id: "desc" }],
    select: { origem_id: true, data_movimentacao: true },
  })
  for (const movimento of movimentos) {
    if (movimento.origem_id !== null && !datas.has(movimento.origem_id))
      datas.set(movimento.origem_id, movimento.data_movimentacao)
  }
  return datas
}

/** Compras ENTREGUE do modelo antigo (sem entradas no livro) contam como integralmente recebidas. */
function recebidoEfetivo(
  compra: {
    status: string
    compra_itens: Array<{
      id: number
      id_produto: number
      quantidade: { toFixed(c: number): string }
    }>
  },
  mapa: Recebido | undefined,
): Recebido {
  if (mapa?.size) return mapa
  if (compra.status === "ENTREGUE")
    return new Map(compra.compra_itens.map((i) => [i.id, qtd(i.quantidade)]))
  return new Map()
}

const compraAtiva = <T extends { status: string }>(c: T | null) =>
  c && c.status !== "CANCELADA" ? c : null

function validarObservacao(compor: () => string) {
  try {
    return compor()
  } catch (erro) {
    if (erro instanceof ObservacaoForaDoLimite)
      throw new ComprasError(400, erro.message)
    throw erro
  }
}
/**
 * uk_compra_pedido_legado permite UMA compra por pedido no banco e o schema não pode ser alterado aqui.
 * Ao cancelar, a compra solta o vínculo (id_pedido_compra_legado = NULL) e guarda o pedido de origem na observação;
 * a compra, os itens e a auditoria permanecem, e o pedido volta a poder gerar outra compra.
 */
const dadosSoltarPedido = (
  numeroPedido: string,
  observacao: string | null,
) => ({
  id_pedido_compra_legado: null,
  observacao: validarObservacao(() =>
    observacaoPedidoOrigem(numeroPedido, observacao),
  ),
})
const conflito = (mensagem: string) => new ComprasError(409, mensagem)

function acaoInvalida(acao: string, status: string): never {
  throw conflito(`A ação "${acao}" não é permitida para o status ${status}.`)
}

// =====================================================================================
// SOLICITAÇÕES DE COMPRA  (requisicao_compra / item_requisicao_compra)
// Não movimentam estoque. Status do banco: RASCUNHO, ABERTA (solicitada), APROVADA,
// ATENDIDA (convertida em pedido) e CANCELADA (inclui rejeição).
// =====================================================================================

const incluirRequisicao = {
  usuarios: { select: { id: true, nome: true } },
  setores: { select: { nome: true } },
  locais_estoque: { select: { nome: true } },
  _count: { select: { item_requisicao_compra: true } },
} satisfies Prisma.requisicao_compraInclude

function apresentarRequisicao(
  r: Prisma.requisicao_compraGetPayload<{ include: typeof incluirRequisicao }>,
) {
  return {
    id: r.id,
    numero: r.numero,
    status: r.status,
    dataSolicitacao: r.data_solicitacao.toISOString(),
    solicitante: r.usuarios,
    setor: r.setores?.nome ?? null,
    idLocalEstoque: r.id_local_estoque,
    idSetorSolicitante: r.id_setor_solicitante,
    local: r.locais_estoque?.nome ?? null,
    observacao: r.observacao,
    totalItens: r._count.item_requisicao_compra,
  }
}

async function carregarRequisicao(tx: Transaction, ctx: Contexto, id: number) {
  const r = await tx.requisicao_compra.findFirst({
    where: { id, id_empresa: ctx.idEmpresa },
    include: {
      ...incluirRequisicao,
      item_requisicao_compra: {
        orderBy: { id: "asc" },
        include: {
          produtos: { select: { codigo: true, nome: true, unidade: true } },
        },
      },
      pedido_compra: {
        select: { id: true, numero: true, status: true },
        orderBy: { id: "asc" },
      },
    },
  })
  if (!r) throw new ComprasError(404, "Solicitação de compra não encontrada.")
  return r
}
function detalheRequisicao(r: Awaited<ReturnType<typeof carregarRequisicao>>) {
  return {
    ...apresentarRequisicao(r),
    itens: r.item_requisicao_compra.map((i) => ({
      id: i.id,
      idProduto: i.id_produto,
      codigo: i.produtos.codigo,
      nome: i.produtos.nome,
      unidade: i.produtos.unidade,
      quantidade: qtd(i.quantidade),
      observacao: i.observacao,
    })),
    pedidos: r.pedido_compra,
  }
}

export function listarRequisicoes(
  ctx: Contexto,
  input: ListarRequisicoesInput,
) {
  return leitura(async (tx) => {
    const where: Prisma.requisicao_compraWhereInput = {
      id_empresa: ctx.idEmpresa,
      status: input.status,
      data_solicitacao: intervaloDatas(input.de, input.ate),
      OR: input.busca
        ? [
            { numero: { contains: escaparLike(input.busca) } },
            { usuarios: { nome: { contains: escaparLike(input.busca) } } },
          ]
        : undefined,
    }
    const [total, linhas, porStatus] = await Promise.all([
      tx.requisicao_compra.count({ where }),
      tx.requisicao_compra.findMany({
        where,
        include: incluirRequisicao,
        orderBy: [{ data_solicitacao: "desc" }, { id: "desc" }],
        ...paginar(input.pagina, input.limite),
      }),
      tx.requisicao_compra.groupBy({
        by: ["status"],
        where: { id_empresa: ctx.idEmpresa },
        _count: { _all: true },
      }),
    ])
    return {
      requisicoes: linhas.map(apresentarRequisicao),
      paginacao: paginacao(input.pagina, input.limite, total),
      resumo: { porStatus: contar(porStatus) },
      permissoes: ctx.pode,
    }
  })
}

export function consultarRequisicao(ctx: Contexto, id: number) {
  return leitura(async (tx) => ({
    requisicao: detalheRequisicao(await carregarRequisicao(tx, ctx, id)),
  }))
}

async function validarRequisicao(
  tx: Transaction,
  ctx: Contexto,
  input: CriarRequisicaoInput | EditarRequisicaoInput,
) {
  if (input.idLocalEstoque) await exigirLocal(tx, ctx, input.idLocalEstoque)
  if (input.idSetorSolicitante)
    await exigirSetor(tx, ctx, input.idSetorSolicitante)
  await exigirInsumos(
    tx,
    ctx,
    input.itens.map((i) => i.idProduto),
  )
}

export function criarRequisicao(ctx: Contexto, input: CriarRequisicaoInput) {
  return gravacao(ctx, async (tx) => {
    await validarRequisicao(tx, ctx, input)
    const criada = await tx.requisicao_compra.create({
      data: {
        id_empresa: ctx.idEmpresa,
        id_usuario_solicitante: ctx.idUsuario,
        id_local_estoque: input.idLocalEstoque ?? null,
        id_setor_solicitante: input.idSetorSolicitante ?? null,
        numero: await proximoNumero(tx, ctx.idEmpresa, "requisicao_compra"),
        status: input.enviar ? "ABERTA" : "RASCUNHO",
        observacao: input.observacao || null,
        item_requisicao_compra: {
          create: input.itens.map((i) => ({
            id_produto: i.idProduto,
            quantidade: i.quantidade,
            observacao: i.observacao || null,
          })),
        },
      },
    })
    const depois = await carregarRequisicao(tx, ctx, criada.id)
    await auditar(
      tx,
      ctx,
      "requisicao_compra",
      criada.id,
      null,
      detalheRequisicao(depois),
    )
    return { requisicao: detalheRequisicao(depois) }
  })
}

export function editarRequisicao(
  ctx: Contexto,
  id: number,
  input: EditarRequisicaoInput,
) {
  return gravacao(ctx, async (tx) => {
    const antes = detalheRequisicao(await carregarRequisicao(tx, ctx, id))
    if (antes.status !== "RASCUNHO")
      throw conflito("Somente solicitações em rascunho podem ser editadas.")
    await validarRequisicao(tx, ctx, input)
    await tx.item_requisicao_compra.deleteMany({
      where: { id_requisicao_compra: id },
    })
    await tx.item_requisicao_compra.createMany({
      data: input.itens.map((i) => ({
        id_requisicao_compra: id,
        id_produto: i.idProduto,
        quantidade: i.quantidade,
        observacao: i.observacao || null,
      })),
    })
    const r = await tx.requisicao_compra.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: "RASCUNHO" },
      data: {
        id_local_estoque: input.idLocalEstoque ?? null,
        id_setor_solicitante: input.idSetorSolicitante ?? null,
        observacao: input.observacao || null,
      },
    })
    if (r.count !== 1)
      throw conflito("A solicitação foi alterada por outra operação.")
    const depois = detalheRequisicao(await carregarRequisicao(tx, ctx, id))
    await auditar(tx, ctx, "requisicao_compra", id, antes, depois)
    return { requisicao: depois }
  })
}

export function acaoRequisicao(ctx: Contexto, id: number, acao: string) {
  return gravacao(ctx, async (tx) => {
    const antes = detalheRequisicao(await carregarRequisicao(tx, ctx, id))
    const novo = proximoStatus(transicoesRequisicao, acao, antes.status)
    if (!novo) acaoInvalida(acao, antes.status)
    if (
      acao === "cancelar" &&
      antes.pedidos.some((p) => p.status !== "CANCELADO")
    )
      throw conflito(
        "Cancele os pedidos de compra desta solicitação antes de cancelá-la.",
      )
    const r = await tx.requisicao_compra.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: antes.status },
      data: { status: novo },
    })
    if (r.count !== 1)
      throw conflito("A solicitação foi alterada por outra operação.")
    const depois = detalheRequisicao(await carregarRequisicao(tx, ctx, id))
    await auditar(tx, ctx, "requisicao_compra", id, antes, depois)
    return { requisicao: depois }
  })
}

// =====================================================================================
// PEDIDOS DE COMPRA  (pedido_compra / item_pedido_compra)
// O schema não possui previsão de entrega, desconto, frete nem total no cabeçalho:
// o total é SEMPRE derivado dos itens (nunca digitado).
// =====================================================================================

const incluirPedido = {
  fornecedores: {
    select: { id: true, razao_social: true, nome_fantasia: true },
  },
  usuarios: { select: { id: true, nome: true } },
  requisicao_compra: { select: { id: true, numero: true } },
  compras: { select: { id: true, codigo: true, status: true } },
  item_pedido_compra: { select: { valor_total: true } },
  _count: { select: { nota_fiscal: true } },
} satisfies Prisma.pedido_compraInclude

const nomeFornecedor = (f: {
  razao_social: string
  nome_fantasia: string | null
}) => f.nome_fantasia?.trim() || f.razao_social

function apresentarPedido(
  p: Prisma.pedido_compraGetPayload<{ include: typeof incluirPedido }>,
) {
  return {
    id: p.id,
    numero: p.numero,
    status: p.status,
    dataPedido: p.data_pedido.toISOString(),
    fornecedor: {
      id: p.fornecedores.id,
      nome: nomeFornecedor(p.fornecedores),
      razaoSocial: p.fornecedores.razao_social,
    },
    responsavel: p.usuarios,
    requisicao: p.requisicao_compra,
    compra: compraAtiva(p.compras),
    observacao: p.observacao,
    totalItens: p.item_pedido_compra.length,
    valorTotal: somarValores(
      p.item_pedido_compra.map((i) => dinheiro(i.valor_total)),
    ),
    notasFiscais: p._count.nota_fiscal,
  }
}

async function carregarPedido(tx: Transaction, ctx: Contexto, id: number) {
  const p = await tx.pedido_compra.findFirst({
    where: { id, id_empresa: ctx.idEmpresa },
    include: {
      ...incluirPedido,
      item_pedido_compra: {
        orderBy: { id: "asc" },
        include: {
          produtos: { select: { codigo: true, nome: true, unidade: true } },
        },
      },
      compras: {
        select: {
          id: true,
          codigo: true,
          status: true,
          compra_itens: {
            select: { id: true, id_produto: true, quantidade: true },
          },
        },
      },
    },
  })
  if (!p) throw new ComprasError(404, "Pedido de compra não encontrado.")
  const ativa = compraAtiva(p.compras)
  const livro = ativa
    ? (await recebidosPorCompra(tx, ctx.idEmpresa, [ativa.id])).get(ativa.id)
    : undefined
  const porProduto = new Map<number, string>()
  if (ativa) {
    const porItem = recebidoEfetivo(ativa, livro)
    for (const item of ativa.compra_itens)
      porProduto.set(
        item.id_produto,
        somarQuantidades(
          porProduto.get(item.id_produto) ?? "0.000",
          porItem.get(item.id) ?? "0.000",
        ),
      )
  }
  return { ...p, recebidos: porProduto }
}
function detalhePedido(p: Awaited<ReturnType<typeof carregarPedido>>) {
  // Recebido = entradas da compra ativa (compra cancelada não conta).
  const ativa = compraAtiva(p.compras)
  const recebidoPorProduto = p.recebidos
  return {
    ...apresentarPedido(p),
    compra: ativa
      ? { id: ativa.id, codigo: ativa.codigo, status: ativa.status }
      : null,
    itens: p.item_pedido_compra.map((i) => {
      const pedida = qtd(i.quantidade)
      const recebida = recebidoPorProduto.get(i.id_produto) ?? "0.000"
      return {
        id: i.id,
        idProduto: i.id_produto,
        codigo: i.produtos.codigo,
        nome: i.produtos.nome,
        unidade: i.produtos.unidade,
        quantidadePedida: pedida,
        quantidadeRecebida: recebida,
        quantidadePendente: quantidadePendente(pedida, recebida),
        valorUnitario: dinheiro(i.valor_unitario),
        valorTotal: dinheiro(i.valor_total),
      }
    }),
  }
}

export function listarPedidos(ctx: Contexto, input: ListarPedidosInput) {
  return leitura(async (tx) => {
    const where: Prisma.pedido_compraWhereInput = {
      id_empresa: ctx.idEmpresa,
      status: input.status,
      id_fornecedor: input.idFornecedor,
      data_pedido: intervaloDatas(input.de, input.ate),
      OR: input.busca
        ? [
            { numero: { contains: escaparLike(input.busca) } },
            {
              fornecedores: {
                razao_social: { contains: escaparLike(input.busca) },
              },
            },
            {
              fornecedores: {
                nome_fantasia: { contains: escaparLike(input.busca) },
              },
            },
          ]
        : undefined,
    }
    const [total, linhas, porStatus, aberto] = await Promise.all([
      tx.pedido_compra.count({ where }),
      tx.pedido_compra.findMany({
        where,
        include: incluirPedido,
        orderBy: [{ data_pedido: "desc" }, { id: "desc" }],
        ...paginar(input.pagina, input.limite),
      }),
      tx.pedido_compra.groupBy({
        by: ["status"],
        where: { id_empresa: ctx.idEmpresa },
        _count: { _all: true },
      }),
      tx.item_pedido_compra.aggregate({
        _sum: { valor_total: true },
        where: {
          pedido_compra: {
            id_empresa: ctx.idEmpresa,
            status: { in: ["EMITIDO", "PARCIAL"] },
          },
        },
      }),
    ])
    return {
      pedidos: linhas.map(apresentarPedido),
      paginacao: paginacao(input.pagina, input.limite, total),
      resumo: {
        porStatus: contar(porStatus),
        valorEmAberto: dinheiro(
          aberto._sum.valor_total ?? new Prisma.Decimal(0),
        ),
      },
      permissoes: ctx.pode,
    }
  })
}

export function consultarPedido(ctx: Contexto, id: number) {
  return leitura(async (tx) => ({
    pedido: detalhePedido(await carregarPedido(tx, ctx, id)),
  }))
}

function itensDoPedido(itens: CriarPedidoInput["itens"]) {
  const linhas = itens.map((i) => ({
    id_produto: i.idProduto,
    quantidade: i.quantidade,
    valor_unitario: i.valorUnitario,
    valor_total: totalItem(i.quantidade, i.valorUnitario), // calculado pelo sistema
  }))
  somarValores(linhas.map((l) => l.valor_total)) // lança ValorForaDoLimite (400) se não couber no banco
  return linhas
}

export function criarPedido(ctx: Contexto, input: CriarPedidoInput) {
  return gravacao(ctx, async (tx) => {
    await exigirFornecedor(tx, ctx, input.idFornecedor)
    await exigirInsumos(
      tx,
      ctx,
      input.itens.map((i) => i.idProduto),
    )
    if (input.idRequisicaoCompra) {
      const req = await tx.requisicao_compra.findFirst({
        where: { id: input.idRequisicaoCompra, id_empresa: ctx.idEmpresa },
        select: { id: true, status: true },
      })
      if (!req)
        throw new ComprasError(400, "Solicitação de compra não encontrada.")
      if (req.status !== "APROVADA")
        throw conflito(
          "Somente solicitações aprovadas podem ser convertidas em pedido.",
        )
      const ok = await tx.requisicao_compra.updateMany({
        where: { id: req.id, id_empresa: ctx.idEmpresa, status: "APROVADA" },
        data: { status: "ATENDIDA" },
      })
      if (ok.count !== 1)
        throw conflito("A solicitação foi alterada por outra operação.")
    }
    const criado = await tx.pedido_compra.create({
      data: {
        id_empresa: ctx.idEmpresa,
        id_fornecedor: input.idFornecedor,
        id_requisicao_compra: input.idRequisicaoCompra ?? null,
        id_usuario: ctx.idUsuario,
        numero: await proximoNumero(tx, ctx.idEmpresa, "pedido_compra"),
        status: input.emitir ? "EMITIDO" : "RASCUNHO",
        observacao: input.observacao || null,
        item_pedido_compra: { create: itensDoPedido(input.itens) },
      },
    })
    const depois = detalhePedido(await carregarPedido(tx, ctx, criado.id))
    await auditar(tx, ctx, "pedido_compra", criado.id, null, depois)
    return { pedido: depois }
  })
}

export function editarPedido(
  ctx: Contexto,
  id: number,
  input: EditarPedidoInput,
) {
  return gravacao(ctx, async (tx) => {
    const antes = detalhePedido(await carregarPedido(tx, ctx, id))
    if (antes.status !== "RASCUNHO")
      throw conflito("Somente pedidos em rascunho podem ser editados.")
    await exigirFornecedor(tx, ctx, input.idFornecedor)
    await exigirInsumos(
      tx,
      ctx,
      input.itens.map((i) => i.idProduto),
    )
    await tx.item_pedido_compra.deleteMany({ where: { id_pedido_compra: id } })
    await tx.item_pedido_compra.createMany({
      data: itensDoPedido(input.itens).map((i) => ({
        ...i,
        id_pedido_compra: id,
      })),
    })
    const r = await tx.pedido_compra.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: "RASCUNHO" },
      data: {
        id_fornecedor: input.idFornecedor,
        observacao: input.observacao || null,
      },
    })
    if (r.count !== 1)
      throw conflito("O pedido foi alterado por outra operação.")
    const depois = detalhePedido(await carregarPedido(tx, ctx, id))
    await auditar(tx, ctx, "pedido_compra", id, antes, depois)
    return { pedido: depois }
  })
}

export function acaoPedido(ctx: Contexto, id: number, acao: string) {
  return gravacao(ctx, async (tx) => {
    const antes = detalhePedido(await carregarPedido(tx, ctx, id))
    const novo = proximoStatus(transicoesPedido, acao, antes.status)
    if (!novo) acaoInvalida(acao, antes.status)
    if (acao === "emitir") await exigirFornecedor(tx, ctx, antes.fornecedor.id)
    if (acao === "cancelar") {
      if (antes.compra)
        throw conflito(
          "Cancele a compra vinculada (e suas notas) antes de cancelar o pedido.",
        )
      // Notas ativas ligadas direto ao pedido OU via compra do pedido impedem o cancelamento.
      const notasAtivas = await tx.nota_fiscal.count({
        where: {
          id_empresa: ctx.idEmpresa,
          status: { not: "CANCELADA" },
          OR: [
            { id_pedido_compra: id },
            { compras: { id_pedido_compra_legado: id } },
          ],
        },
      })
      if (notasAtivas)
        throw conflito(
          "O pedido possui nota fiscal ativa vinculada. Cancele a nota antes de cancelar o pedido.",
        )
    }
    const r = await tx.pedido_compra.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: antes.status },
      data: { status: novo },
    })
    if (r.count !== 1)
      throw conflito("O pedido foi alterado por outra operação.")
    if (acao === "cancelar" && antes.requisicao) {
      // Reabre a solicitação para nova conversão, se nenhum outro pedido ativo a atende.
      const ativos = await tx.pedido_compra.count({
        where: {
          id_requisicao_compra: antes.requisicao.id,
          id_empresa: ctx.idEmpresa,
          status: { not: "CANCELADO" },
        },
      })
      if (!ativos)
        await tx.requisicao_compra.updateMany({
          where: {
            id: antes.requisicao.id,
            id_empresa: ctx.idEmpresa,
            status: "ATENDIDA",
          },
          data: { status: "APROVADA" },
        })
    }
    const depois = detalhePedido(await carregarPedido(tx, ctx, id))
    await auditar(tx, ctx, "pedido_compra", id, antes, depois)
    return { pedido: depois }
  })
}

// =====================================================================================
// COMPRAS / RECEBIMENTO  (compras / compra_itens)
// EMITIDA = aguardando recebimento · ENTREGUE = recebida. Compra e nota usam
// o mesmo recebimento físico transacional e o serviço oficial de estoque.
// =====================================================================================

const incluirCompra = {
  fornecedores: {
    select: { id: true, razao_social: true, nome_fantasia: true },
  },
  usuarios: { select: { id: true, nome: true } },
  locais_estoque: { select: { id: true, nome: true } },
  pedido_compra: { select: { id: true, numero: true } },
  compra_itens: {
    select: {
      id: true,
      id_cor: true,
      id_tamanho: true,
      id_produto: true,
      valor_total: true,
      quantidade: true,
    },
  },
  _count: { select: { nota_fiscal: true } },
} satisfies Prisma.comprasInclude

function apresentarCompra(
  c: Prisma.comprasGetPayload<{ include: typeof incluirCompra }>,
  recebido: Recebido,
  dataConclusao: Date | null = null,
) {
  const recebimento = situacaoRecebimento(
    c.compra_itens.map((i) => ({
      pedida: qtd(i.quantidade),
      recebida: recebido.get(i.id) ?? "0.000",
    })),
  )
  return {
    id: c.id,
    codigo: c.codigo,
    status: c.status,
    origem: c.origem,
    dataEmissao: c.data_emissao.toISOString(),
    dataEntregaPrevista: c.data_entrega_prevista
      ? formatarDiaCivil(c.data_entrega_prevista)
      : null,
    dataRecebimentoConcluido:
      recebimento === "TOTAL" && dataConclusao
        ? dataConclusao.toISOString()
        : null,
    situacaoPrazo: situacaoPrazoCompra(c, recebimento, dataConclusao),
    dataAtualizacao: c.data_atualizacao.toISOString(),
    fornecedor: {
      id: c.fornecedores.id,
      nome: nomeFornecedor(c.fornecedores),
      razaoSocial: c.fornecedores.razao_social,
    },
    responsavel: c.usuarios,
    local: c.locais_estoque,
    pedido: c.pedido_compra,
    observacao: c.observacao,
    totalItens: c.compra_itens.length,
    valorTotal: somarValores(
      c.compra_itens.map((i) => dinheiro(i.valor_total)),
    ),
    notasFiscais: c._count.nota_fiscal,
    recebimento,
  }
}

async function carregarCompra(tx: Transaction, ctx: Contexto, id: number) {
  const c = await tx.compras.findFirst({
    where: { id, id_empresa: ctx.idEmpresa },
    include: {
      ...incluirCompra,
      compra_itens: {
        orderBy: { id: "asc" },
        include: {
          produtos: {
            select: {
              codigo: true,
              nome: true,
              unidade: true,
              produto_variacoes: {
                where: { id_empresa: ctx.idEmpresa, status: "ATIVO" },
                include: { cores: true, tamanhos: true },
              },
            },
          },
        },
      },
      pedido_compra: { select: { id: true, numero: true, status: true } },
      nota_fiscal: {
        select: { id: true, numero: true, serie: true, status: true },
        orderBy: { id: "asc" },
      },
    },
  })
  if (!c) throw new ComprasError(404, "Compra não encontrada.")
  const movimentos = await tx.movimentacao_estoque.findMany({
    where: {
      id_empresa: ctx.idEmpresa,
      origem_tipo: ORIGEM_RECEBIMENTO,
      origem_id: id,
      tipo: "ENTRADA_NF",
    },
    orderBy: { id: "asc" },
    include: {
      compra_recebimento_linha: true,
      produto_variacoes: true,
      usuarios: { select: { id: true, nome: true } },
      produtos: { select: { codigo: true, nome: true } },
    },
  })
  return { ...c, movimentos }
}
/** Quantidades recebidas por produto, a partir do livro (movimentações da compra). */
function recebidoDaCompra(c: Awaited<ReturnType<typeof carregarCompra>>) {
  return recebidoEfetivo(c, recebidosPorItem(c.compra_itens, c.movimentos))
}

/** Agrupa as movimentações em etapas de recebimento pelo token [rec:<chave>]. */
function historicoRecebimentos(movimentos: Movimento[]) {
  const etapas = new Map<
    string,
    {
      id: number
      data: string
      usuario: { id: number; nome: string }
      observacao: string | null
      itens: Array<{
        idProduto: number
        codigo: string
        nome: string
        quantidade: string
      }>
    }
  >()
  for (const m of movimentos) {
    const token = TOKEN_RECEBIMENTO.exec(m.observacao ?? "")?.[1]
    const chave = token ? `rec:${token}` : `mov:${m.id}`
    const texto =
      (m.observacao ?? "").replace(TOKEN_RECEBIMENTO, "").trim() || null
    const etapa = etapas.get(chave) ?? {
      id: m.id,
      data: m.data_movimentacao.toISOString(),
      usuario: m.usuarios,
      observacao: texto,
      itens: [],
    }
    etapa.itens.push({
      idProduto: m.id_produto,
      codigo: m.produtos.codigo,
      nome: m.produtos.nome,
      quantidade: qtd(m.quantidade),
    })
    etapas.set(chave, etapa)
  }
  return [...etapas.values()]
}

function detalheCompra(c: Awaited<ReturnType<typeof carregarCompra>>) {
  const recebido = recebidoDaCompra(c)
  const total = situacaoRecebimento(
    c.compra_itens.map((i) => ({
      pedida: qtd(i.quantidade),
      recebida: recebido.get(i.id) ?? "0.000",
    })),
  )
  const dataConclusao =
    total === "TOTAL"
      ? c.movimentos.reduce<Date | null>(
          (maisRecente, movimento) =>
            !maisRecente || movimento.data_movimentacao > maisRecente
              ? movimento.data_movimentacao
              : maisRecente,
          null,
        )
      : null
  return {
    ...apresentarCompra(c, recebido, dataConclusao),
    pedido: c.pedido_compra
      ? { id: c.pedido_compra.id, numero: c.pedido_compra.numero }
      : null,
    itens: c.compra_itens.map((i) => {
      const pedida = qtd(i.quantidade) // quantidade comprada = referência do saldo
      const recebida = recebido.get(i.id) ?? "0.000"
      return {
        id: i.id,
        idProduto: i.id_produto,
        idVariacao:
          i.produtos.produto_variacoes.find(
            (v) =>
              (i.id_cor || i.id_tamanho) &&
              v.id_cor === i.id_cor &&
              v.id_tamanho === i.id_tamanho,
          )?.id ?? null,
        variacoes: i.produtos.produto_variacoes
          .filter((v) => variacaoAtivaNaEmpresa(v, c.id_empresa))
          .filter(
            (v) =>
              !(i.id_cor || i.id_tamanho) ||
              (v.id_cor === i.id_cor && v.id_tamanho === i.id_tamanho),
          )
          .map((v) => ({
            id: v.id,
            nome: [v.cores?.nome, v.tamanhos?.nome].filter(Boolean).join(" / "),
          })),
        codigo: i.produtos.codigo,
        nome: i.produtos.nome,
        unidade: i.produtos.unidade,
        quantidade: pedida,
        valorUnitario: dinheiro(i.valor_unitario),
        valorTotal: dinheiro(i.valor_total),
        quantidadePedida: pedida,
        quantidadeRecebida: recebida,
        quantidadePendente: quantidadePendente(pedida, recebida),
      }
    }),
    recebimentos: historicoRecebimentos(c.movimentos),
    notas: c.nota_fiscal,
  }
}

export function listarCompras(ctx: Contexto, input: ListarComprasInput) {
  return leitura(async (tx) => {
    const where: Prisma.comprasWhereInput = {
      id_empresa: ctx.idEmpresa,
      status: input.status,
      id_fornecedor: input.idFornecedor,
      id_pedido_compra_legado: input.idPedidoCompra,
      data_emissao: intervaloDatas(input.de, input.ate),
      OR: input.busca
        ? [
            { codigo: { contains: escaparLike(input.busca) } },
            {
              pedido_compra: { numero: { contains: escaparLike(input.busca) } },
            },
            {
              fornecedores: {
                razao_social: { contains: escaparLike(input.busca) },
              },
            },
            {
              fornecedores: {
                nome_fantasia: { contains: escaparLike(input.busca) },
              },
            },
          ]
        : undefined,
    }
    const [total, linhas, porStatus, valor] = await Promise.all([
      tx.compras.count({ where }),
      tx.compras.findMany({
        where,
        include: incluirCompra,
        orderBy: [{ data_emissao: "desc" }, { id: "desc" }],
        ...paginar(input.pagina, input.limite),
      }),
      tx.compras.groupBy({
        by: ["status"],
        where: { id_empresa: ctx.idEmpresa },
        _count: { _all: true },
      }),
      tx.compra_itens.aggregate({
        _sum: { valor_total: true },
        where: {
          compras: {
            id_empresa: ctx.idEmpresa,
            status: { in: ["EMITIDA", "ENTREGUE"] },
          },
        },
      }),
    ])
    const livro = await recebidosPorCompra(
      tx,
      ctx.idEmpresa,
      linhas.map((c) => c.id),
    )
    const datasRecebimento = await ultimosRecebimentosPorCompra(
      tx,
      ctx.idEmpresa,
      linhas.map((c) => c.id),
    )
    return {
      compras: linhas.map((c) => {
        const recebido = recebidoEfetivo(c, livro.get(c.id))
        const total = situacaoRecebimento(
          c.compra_itens.map((i) => ({
            pedida: qtd(i.quantidade),
            recebida: recebido.get(i.id) ?? "0.000",
          })),
        )
        return apresentarCompra(
          c,
          recebido,
          total === "TOTAL" ? (datasRecebimento.get(c.id) ?? null) : null,
        )
      }),
      paginacao: paginacao(input.pagina, input.limite, total),
      resumo: {
        porStatus: contar(porStatus),
        valorTotal: dinheiro(valor._sum.valor_total ?? new Prisma.Decimal(0)),
      },
      permissoes: ctx.pode,
    }
  })
}

export function consultarCompra(ctx: Contexto, id: number) {
  return leitura(async (tx) => ({
    compra: detalheCompra(await carregarCompra(tx, ctx, id)),
  }))
}

export function criarCompra(ctx: Contexto, input: CriarCompraInput) {
  return gravacao(ctx, async (tx) => {
    const chave = input.chaveIdempotencia
    const hash = chave
      ? createHash("sha256")
          .update(JSON.stringify([ctx.idUsuario, input]))
          .digest("hex")
      : null
    if (chave) {
      const existente = await tx.compras.findUnique({
        where: {
          id_empresa_chave_criacao: {
            id_empresa: ctx.idEmpresa,
            chave_criacao: chave,
          },
        },
        select: { id: true, hash_criacao: true },
      })
      if (existente) {
        if (existente.hash_criacao !== hash)
          throw conflito(
            "A chave de criação já foi utilizada com dados diferentes.",
          )
        return {
          compra: detalheCompra(await carregarCompra(tx, ctx, existente.id)),
        }
      }
    }
    await exigirLocal(tx, ctx, input.idLocalEstoque)
    let idFornecedor: number
    let idOrdemProducao: number | null = null
    let itens: Array<{
      id_produto: number
      quantidade: string
      valor_unitario: string
      valor_total: string
    }>
    if (input.idPedidoCompra) {
      const pedido = await tx.pedido_compra.findFirst({
        where: { id: input.idPedidoCompra, id_empresa: ctx.idEmpresa },
        include: {
          item_pedido_compra: true,
          compras: {
            select: { id: true, codigo: true, status: true, observacao: true },
          },
        },
      })
      if (!pedido)
        throw new ComprasError(400, "Pedido de compra não encontrado.")
      if (pedido.status !== "EMITIDO")
        throw conflito("Somente pedidos emitidos podem gerar uma compra.")
      // Compra CANCELADA não bloqueia: só uma compra ativa por pedido.
      const ativa = compraAtiva(pedido.compras)
      if (ativa)
        throw conflito(`O pedido já possui a compra ativa ${ativa.codigo}.`)
      // Cancelada de antes desta correção ainda ocupa o vínculo único do pedido: solta, mantendo o histórico.
      if (pedido.compras)
        await tx.compras.update({
          where: { id: pedido.compras.id },
          data: dadosSoltarPedido(pedido.numero, pedido.compras.observacao),
        })
      idFornecedor = pedido.id_fornecedor
      idOrdemProducao = pedido.id_ordem_producao
      itens = pedido.item_pedido_compra.map((i) => ({
        id_produto: i.id_produto,
        quantidade: qtd(i.quantidade),
        valor_unitario: dinheiro(i.valor_unitario),
        valor_total: dinheiro(i.valor_total),
      }))
    } else {
      idFornecedor = input.idFornecedor!
      await exigirInsumos(
        tx,
        ctx,
        input.itens!.map((i) => i.idProduto),
      )
      itens = input.itens!.map((i) => ({
        id_produto: i.idProduto,
        quantidade: i.quantidade,
        valor_unitario: i.valorUnitario,
        valor_total: totalItem(i.quantidade, i.valorUnitario),
      }))
    }
    // Revalidar também a conversão de pedidos antigos, cuja associação pode ter sido inativada.
    await exigirFornecedor(tx, ctx, idFornecedor)
    somarValores(itens.map((i) => i.valor_total)) // limite do banco (400)
    const criada = await tx.compras.create({
      data: {
        id_empresa: ctx.idEmpresa,
        id_local_estoque: input.idLocalEstoque,
        id_fornecedor: idFornecedor,
        id_ordem_producao: idOrdemProducao,
        id_usuario: ctx.idUsuario,
        id_pedido_compra_legado: input.idPedidoCompra ?? null,
        codigo: await proximoNumero(tx, ctx.idEmpresa, "compras"),
        origem: idOrdemProducao ? "ORDEM_PRODUCAO" : "MANUAL",
        status: input.rascunho ? "RASCUNHO" : "EMITIDA",
        chave_criacao: chave,
        hash_criacao: hash,
        data_emissao: new Date(),
        data_entrega_prevista: input.dataEntregaPrevista
          ? dia(input.dataEntregaPrevista)
          : null,
        observacao: input.observacao || null,
        compra_itens: { create: itens },
      },
    })
    const depois = detalheCompra(await carregarCompra(tx, ctx, criada.id))
    await auditar(tx, ctx, "compras", criada.id, null, depois)
    return { compra: depois }
  })
}

export function atualizarPrevisaoEntrega(
  ctx: Contexto,
  id: number,
  dataEntregaPrevista: PrevisaoEntregaInput["dataEntregaPrevista"],
) {
  return gravacao(ctx, async (tx) => {
    const atual = await carregarCompra(tx, ctx, id)
    if (atual.status === "CANCELADA" || atual.status === "RASCUNHO")
      throw conflito(
        "Informe previsão somente para compra emitida ou entregue.",
      )
    const antes = detalheCompra(atual)
    const resultado = await tx.compras.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: atual.status },
      data: {
        data_entrega_prevista: dataEntregaPrevista
          ? dia(dataEntregaPrevista)
          : null,
        data_atualizacao: new Date(),
      },
    })
    if (resultado.count !== 1)
      throw conflito("A compra foi alterada por outra operação.")
    const depois = detalheCompra(await carregarCompra(tx, ctx, id))
    await auditar(tx, ctx, "compras", id, antes, depois)
    return { compra: depois }
  })
}

export function receberCompra(
  ctx: Contexto,
  id: number,
  input: ReceberCompraInput,
) {
  return gravacao(
    ctx,
    async (tx) => {
      const chave = input.chaveIdempotencia ?? randomUUID()
      const op = await executarNaTransacao(
        tx,
        ctx,
        chave,
        "RECEBER_COMPRA",
        { id, ...input },
        [
          ["COMPRAS", "editar"],
          ["ESTOQUE", "criar"],
        ],
        async () => {
          const historico = await carregarFisico(tx, ctx, id)
          if (
            historico.movimentos.some(
              (m) =>
                m.chave_operacao == null &&
                TOKEN_RECEBIMENTO.exec(m.observacao ?? "")?.[1] === chave,
            )
          )
            throw conflito(
              "Chave de recebimento do protocolo antigo. Consulte o histórico antes de iniciar outra tentativa.",
            )
          await receberFisico(
            tx,
            ctx,
            id,
            input.itens,
            chave,
            input.idSetorDestino,
            input.observacao,
          )
          const depois = detalheCompra(await carregarCompra(tx, ctx, id))
          return JSON.parse(
            JSON.stringify({ compra: depois, chave }),
          ) as Prisma.InputJsonValue
        },
      )
      return {
        ...(op.dados as unknown as {
          compra: ReturnType<typeof detalheCompra>
          chave: string
        }),
        repetido: !op.criado,
      }
    },
    { repetirDisputa: 2, timeout: 60000 },
  )
}

async function prepararConfirmacao(
  tx: Transaction,
  ctx: Contexto,
  id: number,
  input: PlanoCompraInput,
) {
  const compra = await tx.compras.findFirst({
    where: { id, id_empresa: ctx.idEmpresa },
    include: { compra_itens: true },
  })
  if (!compra) throw new ComprasError(404, "Compra não encontrada.")
  const existente = await tx.planos_pagamento_compra.findUnique({
    where: {
      id_empresa_id_compra: { id_empresa: ctx.idEmpresa, id_compra: id },
    },
  })
  const vencimentos = [...input.vencimentos].sort()
  if (existente) {
    if (
      existente.id_categoria !== input.idCategoria ||
      JSON.stringify(existente.vencimentos) !== JSON.stringify(vencimentos)
    )
      throw conflito("A compra já possui plano financeiro confirmado.")
    return { compra, existente } as const
  }
  if (
    await tx.contas_pagar.count({
      where: { id_compra: id, id_empresa: ctx.idEmpresa },
    })
  )
    throw conflito(
      "A compra possui títulos legados. Concilie os registros antes de confirmar.",
    )
  if (compra.status !== "RASCUNHO")
    throw conflito("Somente compras em rascunho podem ser confirmadas.")
  await exigirFornecedor(tx, ctx, compra.id_fornecedor)
  await exigirLocal(tx, ctx, compra.id_local_estoque)
  await exigirInsumos(
    tx,
    ctx,
    compra.compra_itens.map((item) => item.id_produto),
  )
  if (
    !compra.compra_itens.length ||
    compra.compra_itens.some(
      (item) =>
        !quantidadeValida(qtd(item.quantidade)) ||
        !valorValido(dinheiro(item.valor_unitario)),
    )
  )
    throw new ComprasError(
      400,
      "A compra precisa ter itens com quantidades e valores válidos.",
    )
  const total = somarValores(
    compra.compra_itens.map((item) =>
      totalItem(qtd(item.quantidade), dinheiro(item.valor_unitario)),
    ),
  )
  const plano = await prepararPlanoCompra(
    tx,
    ctx.idEmpresa,
    input.idCategoria,
    total,
    vencimentos,
  )
  return { compra, plano } as const
}

export function preverPlanoCompra(
  ctx: Contexto,
  id: number,
  input: PlanoCompraInput,
) {
  return leitura(async (tx) => {
    const resultado = await prepararConfirmacao(tx, ctx, id, input)
    if (!resultado.plano)
      throw conflito("A compra já possui plano financeiro confirmado.")
    return { plano: resultado.plano }
  })
}

export function confirmarCompra(
  ctx: Contexto,
  id: number,
  input: PlanoCompraInput,
) {
  return gravacao(
    ctx,
    async (tx) => {
      const resultado = await prepararConfirmacao(tx, ctx, id, input)
      if (resultado.existente)
        return {
          idCompra: id,
          status: resultado.compra.status,
          confirmada: true,
        }
      await gerarPlanoCompra(tx, ctx, id, input.idCategoria, resultado.plano)
      const atualizada = await tx.compras.updateMany({
        where: { id, id_empresa: ctx.idEmpresa, status: "RASCUNHO" },
        data: { status: "EMITIDA", data_atualizacao: new Date() },
      })
      if (atualizada.count !== 1)
        throw conflito("A compra foi alterada por outra operação.")
      await auditar(
        tx,
        ctx,
        "compras",
        id,
        { status: "RASCUNHO" },
        { status: "EMITIDA" },
      )
      return { idCompra: id, status: "EMITIDA", confirmada: true }
    },
    { repetirConflito: true },
  )
}

export function acaoCompra(ctx: Contexto, id: number, acao: string) {
  return gravacao(ctx, async (tx) => {
    const antes = detalheCompra(await carregarCompra(tx, ctx, id))
    const novo = proximoStatus(transicoesCompra, acao, antes.status)
    if (!novo) acaoInvalida(acao, antes.status)
    if (novo === "CANCELADA") {
      if (antes.recebimentos.length)
        throw conflito(
          "Compra com recebimentos registrados não pode ser cancelada: o estoque já recebeu entradas.",
        )
      if (antes.notas.some((n) => n.status !== "CANCELADA"))
        throw conflito(
          "Cancele as notas fiscais vinculadas antes de cancelar a compra.",
        )
    }
    const dadosVinculo =
      novo === "CANCELADA" && antes.pedido
        ? dadosSoltarPedido(antes.pedido.numero, antes.observacao)
        : {}
    if (novo === "CANCELADA") await cancelarPlanoCompra(tx, ctx, id)
    const r = await tx.compras.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: antes.status },
      data: {
        status: novo,
        data_atualizacao: new Date(),
        // Cancelada libera o pedido para gerar outra compra (ver dadosSoltarPedido).
        ...dadosVinculo,
      },
    })
    if (r.count !== 1)
      throw conflito("A compra foi alterada por outra operação.")
    const depois = detalheCompra(await carregarCompra(tx, ctx, id))
    await auditar(tx, ctx, "compras", id, antes, depois)
    return { compra: depois }
  })
}

// =====================================================================================
// NOTAS FISCAIS DE ENTRADA: cabeçalho, conferência e processamento físico distinto; sem SEFAZ.
// =====================================================================================

const incluirNota = {
  fornecedores: {
    select: { id: true, razao_social: true, nome_fantasia: true },
  },
  compras: { select: { id: true, codigo: true } },
  pedido_compra: { select: { id: true, numero: true } },
} satisfies Prisma.nota_fiscalInclude

function apresentarNota(
  n: Prisma.nota_fiscalGetPayload<{ include: typeof incluirNota }>,
) {
  return {
    id: n.id,
    numero: n.numero,
    serie: n.serie,
    chaveAcesso: n.chave_acesso,
    status: n.status,
    dataEmissao: n.data_emissao?.toISOString() ?? null,
    dataRecebimento: n.data_recebimento?.toISOString() ?? null,
    valorTotal: dinheiro(n.valor_total),
    fornecedor: {
      id: n.fornecedores.id,
      nome: nomeFornecedor(n.fornecedores),
      razaoSocial: n.fornecedores.razao_social,
    },
    compra: n.compras,
    pedido: n.pedido_compra,
    entradaProcessada: n.entrada_processada,
    versao: n.versao,
    dataProcessamento: n.data_processamento?.toISOString() ?? null,
    observacao: n.observacao,
  }
}
async function carregarNota(tx: Transaction, ctx: Contexto, id: number) {
  const n = await tx.nota_fiscal.findFirst({
    where: { id, id_empresa: ctx.idEmpresa },
    include: incluirNota,
  })
  if (!n) throw new ComprasError(404, "Nota fiscal não encontrada.")
  return apresentarNota(n)
}

export function listarNotas(ctx: Contexto, input: ListarNotasInput) {
  return leitura(async (tx) => {
    const busca = input.busca ? escaparLike(input.busca) : undefined
    const where: Prisma.nota_fiscalWhereInput = {
      id_empresa: ctx.idEmpresa,
      status: input.status,
      id_fornecedor: input.idFornecedor,
      id_compra: input.idCompra,
      data_emissao: intervaloDatas(input.de, input.ate),
      OR: busca
        ? [
            { numero: { contains: busca } },
            { chave_acesso: { contains: busca } },
            { fornecedores: { razao_social: { contains: busca } } },
            { fornecedores: { nome_fantasia: { contains: busca } } },
          ]
        : undefined,
    }
    const [total, linhas, porStatus, valor] = await Promise.all([
      tx.nota_fiscal.count({ where }),
      tx.nota_fiscal.findMany({
        where,
        include: incluirNota,
        orderBy: [{ data_emissao: "desc" }, { id: "desc" }],
        ...paginar(input.pagina, input.limite),
      }),
      tx.nota_fiscal.groupBy({
        by: ["status"],
        where: { id_empresa: ctx.idEmpresa },
        _count: { _all: true },
      }),
      tx.nota_fiscal.aggregate({
        _sum: { valor_total: true },
        where: { id_empresa: ctx.idEmpresa, status: { not: "CANCELADA" } },
      }),
    ])
    return {
      notas: linhas.map(apresentarNota),
      paginacao: paginacao(input.pagina, input.limite, total),
      resumo: {
        porStatus: contar(porStatus),
        valorTotal: dinheiro(valor._sum.valor_total ?? new Prisma.Decimal(0)),
      },
      permissoes: ctx.pode,
    }
  })
}

export function consultarNota(ctx: Contexto, id: number) {
  return leitura(async (tx) => ({
    nota: {
      ...(await carregarNota(tx, ctx, id)),
      ...(await consultarConferencia(tx, ctx, id)),
    },
  }))
}

/** Valida vínculos (mesma empresa e mesmo fornecedor) e resolve o valor total. */
async function resolverNota(
  tx: Transaction,
  ctx: Contexto,
  input: CriarNotaInput | EditarNotaInput,
  idAtual?: number,
) {
  await exigirFornecedor(tx, ctx, input.idFornecedor)
  let idPedido = input.idPedidoCompra ?? null

  if (input.idCompra) {
    const compra = await tx.compras.findFirst({
      where: { id: input.idCompra, id_empresa: ctx.idEmpresa },
      include: { compra_itens: { select: { valor_total: true } } },
    })
    if (!compra) throw new ComprasError(400, "Compra não encontrada.")
    if (compra.status === "CANCELADA")
      throw conflito("Não é possível vincular nota a uma compra cancelada.")
    if (compra.id_fornecedor !== input.idFornecedor)
      throw new ComprasError(
        400,
        "O fornecedor da nota deve ser o mesmo da compra.",
      )
    if (idPedido && compra.id_pedido_compra_legado !== idPedido)
      throw new ComprasError(
        400,
        "A compra informada não pertence ao pedido informado.",
      )
    idPedido = compra.id_pedido_compra_legado
  }
  if (idPedido) {
    const pedido = await tx.pedido_compra.findFirst({
      where: { id: idPedido, id_empresa: ctx.idEmpresa },
      select: { id_fornecedor: true, status: true },
    })
    if (!pedido) throw new ComprasError(400, "Pedido de compra não encontrado.")
    if (pedido.status === "CANCELADO")
      throw conflito("Não é possível vincular nota a um pedido cancelado.")
    if (pedido.id_fornecedor !== input.idFornecedor)
      throw new ComprasError(
        400,
        "O fornecedor da nota deve ser o mesmo do pedido.",
      )
  }
  const valorTotal = input.valorTotal ?? null
  if (valorTotal === null)
    throw new ComprasError(400, "Informe o valor total da nota.")
  const duplicada = await tx.nota_fiscal.findFirst({
    where: {
      id: idAtual ? { not: idAtual } : undefined,
      OR: [
        { id_empresa: ctx.idEmpresa, numero: input.numero, serie: input.serie },
        { chave_acesso: input.chaveAcesso },
      ],
    },
    select: { id: true, chave_acesso: true },
  })
  if (duplicada)
    throw conflito(
      duplicada.chave_acesso === input.chaveAcesso
        ? "Esta chave de acesso já está cadastrada."
        : "Já existe uma nota com este número e série.",
    )
  return {
    id_fornecedor: input.idFornecedor,
    id_compra: input.idCompra ?? null,
    id_pedido_compra: idPedido,
    numero: input.numero,
    serie: input.serie,
    chave_acesso: input.chaveAcesso,
    data_emissao: input.dataEmissao ? dia(input.dataEmissao) : null,
    data_recebimento: input.dataRecebimento ? dia(input.dataRecebimento) : null,
    valor_total: valorTotal,
    observacao: input.observacao || null,
  }
}

export function criarNota(
  ctx: Contexto,
  input: CriarNotaInput & { itens?: LinhaNota[] },
) {
  return gravacao(ctx, async (tx) => {
    await conferir(tx, ctx, [["NOTAS_FISCAIS", "criar"]])
    const dados = await resolverNota(tx, ctx, input)
    const criada = await tx.nota_fiscal.create({
      data: { ...dados, id_empresa: ctx.idEmpresa, status: "PENDENTE" },
    })
    if (input.itens) await gravarItensNota(tx, ctx, criada.id, input.itens)
    const depois = await carregarNota(tx, ctx, criada.id)
    await auditar(tx, ctx, "nota_fiscal", criada.id, null, depois)
    return { nota: depois }
  })
}

export function editarNota(ctx: Contexto, id: number, input: EditarNotaInput) {
  return gravacao(ctx, async (tx) => {
    await conferir(tx, ctx, [["NOTAS_FISCAIS", "editar"]])
    const antes = await carregarNota(tx, ctx, id)
    if (
      input.versaoEsperada !== undefined &&
      input.versaoEsperada !== antes.versao
    )
      throw conflito("A nota foi alterada. Recarregue o cadastro.")
    if (antes.status === "CANCELADA" || antes.entradaProcessada)
      throw conflito(
        "Notas canceladas ou com entrada processada não podem ser editadas.",
      )
    const idCompra =
      input.idCompra === undefined ? (antes.compra?.id ?? null) : input.idCompra
    if (
      antes.compra !== null &&
      antes.compra.id !== idCompra &&
      (await tx.item_nota_fiscal.count({ where: { id_nota_fiscal: id } }))
    )
      throw conflito(
        "Remova e salve os itens da conferência antes de trocar a compra vinculada.",
      )
    const idPedidoCompra =
      input.idPedidoCompra === undefined &&
      idCompra === null &&
      antes.compra === null &&
      input.idFornecedor === antes.fornecedor.id
        ? antes.pedido?.id
        : input.idPedidoCompra
    const dados = await resolverNota(
      tx,
      ctx,
      { ...input, idCompra, idPedidoCompra },
      id,
    )
    const preservarRecebimento =
      antes.status === "RECEBIDA" &&
      (!input.dataRecebimento ||
        (antes.dataRecebimento !== null &&
          input.dataRecebimento ===
            formatarDiaCivil(new Date(antes.dataRecebimento))))
    const r = await tx.nota_fiscal.updateMany({
      where: {
        id,
        id_empresa: ctx.idEmpresa,
        status: antes.status,
        versao: antes.versao,
        entrada_processada: false,
      },
      data: {
        ...dados,
        data_recebimento: preservarRecebimento
          ? undefined
          : dados.data_recebimento,
        versao: { increment: 1 },
      },
    })
    if (r.count !== 1) throw conflito("A nota foi alterada por outra operação.")
    const depois = await carregarNota(tx, ctx, id)
    await auditar(tx, ctx, "nota_fiscal", id, antes, depois)
    return { nota: depois }
  })
}

export function acaoNota(
  ctx: Contexto,
  id: number,
  acao: string,
  dataRecebimento?: string,
) {
  return gravacao(ctx, async (tx) => {
    await conferir(tx, ctx, [["NOTAS_FISCAIS", "editar"]])
    const antes = await carregarNota(tx, ctx, id)
    const novo = proximoStatus(transicoesNota, acao, antes.status)
    if (!novo) acaoInvalida(acao, antes.status)
    if (acao === "cancelar" && antes.entradaProcessada)
      throw conflito(
        "Nota com entrada já processada no estoque não pode ser cancelada aqui.",
      )
    const r = await tx.nota_fiscal.updateMany({
      where: { id, id_empresa: ctx.idEmpresa, status: antes.status },
      data: {
        status: novo,
        versao: { increment: 1 },
        data_recebimento:
          acao === "receber"
            ? dataRecebimento
              ? dia(dataRecebimento)
              : new Date()
            : undefined,
      },
    })
    if (r.count !== 1) throw conflito("A nota foi alterada por outra operação.")
    const depois = await carregarNota(tx, ctx, id)
    await auditar(tx, ctx, "nota_fiscal", id, antes, depois)
    return { nota: depois }
  })
}

// =====================================================================================
// OPÇÕES para seletores (insumos, fornecedores, locais e setores da empresa)
// =====================================================================================

export function listarOpcoes(ctx: Contexto, input: OpcoesInput) {
  return leitura(async (tx) => {
    const busca = input.busca ? escaparLike(input.busca) : undefined
    const { skip, take } = paginar(input.pagina, input.limite)
    // Ordenação estável (nome, id) + skip/take: páginas sucessivas não repetem registros.
    const resposta = <T>(opcoes: T[], total: number) => ({
      opcoes,
      paginacao: {
        ...paginacao(input.pagina, input.limite, total),
        temMais: skip + opcoes.length < total,
      },
    })
    if (input.tipo === "categorias_financeiras") {
      const where: Prisma.categoria_financeiraWhereInput = {
        id_empresa: ctx.idEmpresa,
        status: "ATIVA",
        tipo: { in: ["DESPESA", "AMBOS"] },
        nome: busca ? { contains: busca } : undefined,
      }
      const [total, itens] = await Promise.all([
        tx.categoria_financeira.count({ where }),
        tx.categoria_financeira.findMany({
          where,
          select: { id: true, nome: true },
          orderBy: [{ nome: "asc" }, { id: "asc" }],
          skip,
          take,
        }),
      ])
      return resposta(itens, total)
    }
    if (input.tipo === "insumos") {
      const where: Prisma.produtosWhereInput = {
        ...insumoDaEmpresa(ctx.idEmpresa),
        OR: busca
          ? [{ nome: { contains: busca } }, { codigo: { contains: busca } }]
          : undefined,
      }
      const [total, itens] = await Promise.all([
        tx.produtos.count({ where }),
        tx.produtos.findMany({
          where,
          select: { id: true, nome: true, codigo: true, unidade: true },
          orderBy: [{ nome: "asc" }, { id: "asc" }],
          skip,
          take,
        }),
      ])
      return resposta(itens, total)
    }
    if (input.tipo === "fornecedores") {
      const where: Prisma.fornecedoresWhereInput = {
        AND: [
          fornecedorDaEmpresa(ctx.idEmpresa),
          busca
            ? {
                OR: [
                  { razao_social: { contains: busca } },
                  { nome_fantasia: { contains: busca } },
                  { cnpj: { contains: busca } },
                ],
              }
            : {},
        ],
      }
      const [total, itens] = await Promise.all([
        tx.fornecedores.count({ where }),
        tx.fornecedores.findMany({
          where,
          select: {
            id: true,
            id_empresa: true,
            razao_social: true,
            nome_fantasia: true,
            cnpj: true,
            empresa_fornecedor: {
              where: { id_empresa: ctx.idEmpresa, status: "ATIVO" },
              select: {
                prazo_pagamento: true,
                prazo_entrega: true,
                observacao: true,
              },
            },
          },
          orderBy: [{ razao_social: "asc" }, { id: "asc" }],
          skip,
          take,
        }),
      ])
      return resposta(
        itens.map((f) => ({
          id: f.id,
          nome: nomeFornecedor(f),
          codigo: f.cnpj,
          unidade: null,
          tipoFornecedor:
            f.id_empresa === null ? "GLOBAL_ASSOCIADO" : "ESPECIFICO",
          condicoesComerciais:
            f.id_empresa === null ? (f.empresa_fornecedor[0] ?? null) : null,
        })),
        total,
      )
    }
    if (input.tipo === "pedidos") {
      const where: Prisma.pedido_compraWhereInput = {
        id_empresa: ctx.idEmpresa,
        id_fornecedor: input.idFornecedor,
        status: input.status as Prisma.pedido_compraWhereInput["status"],
        // Seletor para gerar compra: só pedidos sem compra ativa.
        // Sem compra ativa: nenhuma compra ou só uma cancelada (vínculo antigo).
        AND:
          input.ativas === "false"
            ? [
                {
                  OR: [
                    { compras: { is: null } },
                    { compras: { status: "CANCELADA" } },
                  ],
                },
              ]
            : undefined,
        OR: busca
          ? [
              { numero: { contains: busca } },
              { fornecedores: { razao_social: { contains: busca } } },
              { fornecedores: { nome_fantasia: { contains: busca } } },
            ]
          : undefined,
      }
      const [total, itens] = await Promise.all([
        tx.pedido_compra.count({ where }),
        tx.pedido_compra.findMany({
          where,
          select: {
            id: true,
            numero: true,
            fornecedores: {
              select: { razao_social: true, nome_fantasia: true },
            },
          },
          orderBy: [{ id: "desc" }],
          skip,
          take,
        }),
      ])
      return resposta(
        itens.map((p) => ({
          id: p.id,
          nome: p.numero,
          codigo: nomeFornecedor(p.fornecedores),
          unidade: null,
        })),
        total,
      )
    }
    if (input.tipo === "compras") {
      const where: Prisma.comprasWhereInput = {
        id_empresa: ctx.idEmpresa,
        id_fornecedor: input.idFornecedor,
        status:
          input.ativas === "true"
            ? { not: "CANCELADA" }
            : (input.status as Prisma.comprasWhereInput["status"]),
        OR: busca
          ? [
              { codigo: { contains: busca } },
              { fornecedores: { razao_social: { contains: busca } } },
              { fornecedores: { nome_fantasia: { contains: busca } } },
            ]
          : undefined,
      }
      const [total, itens] = await Promise.all([
        tx.compras.count({ where }),
        tx.compras.findMany({
          where,
          select: {
            id: true,
            codigo: true,
            fornecedores: {
              select: { razao_social: true, nome_fantasia: true },
            },
            compra_itens: { select: { valor_total: true } },
          },
          orderBy: [{ id: "desc" }],
          skip,
          take,
        }),
      ])
      return resposta(
        itens.map((c) => ({
          id: c.id,
          nome: c.codigo,
          codigo: nomeFornecedor(c.fornecedores),
          unidade: null,
          valorTotal: somarValores(
            c.compra_itens.map((i) => dinheiro(i.valor_total)),
          ),
        })),
        total,
      )
    }
    const modelo = input.tipo === "locais" ? tx.locais_estoque : tx.setores
    const where = {
      id_empresa: ctx.idEmpresa,
      status: "ATIVO" as const,
      nome: busca ? { contains: busca } : undefined,
    }
    const [total, itens] = await Promise.all([
      (modelo as typeof tx.locais_estoque).count({ where }),
      (modelo as typeof tx.locais_estoque).findMany({
        where,
        select: { id: true, nome: true },
        orderBy: [{ nome: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
    ])
    return resposta(
      itens.map((l) => ({ ...l, codigo: null, unidade: null })),
      total,
    )
  })
}
