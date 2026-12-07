import "server-only"
import { z } from "zod"
import { HttpError, ConflitoTransitorio } from "@/lib/api/errors"
import { enforceRateLimit } from "@/lib/api/rate-limit"
import { PedidoError } from "@/modules/pedidos/pedidos.error"
import { chaveRecebimento } from "@/modules/recebimentos/recebimentos.schema"
import { autorizarVenda } from "./vendas.authorization"
import { VendaError } from "./vendas.error"
import { lerJson, validar } from "./router"
import { idVendaSchema } from "./vendas.schema"
import { confirmarBalcaoSchema } from "./vendas.balcao.schema"
import {
  confirmarBalcao,
  resolverTentativa,
  disponibilidadeBalcao,
  opcoesBalcao,
} from "./vendas.balcao"

const headers = { "Cache-Control": "private, no-store" }
const responder = (data: unknown, status = 200) =>
  Response.json(data, { status, headers })

async function tratar(acao: () => Promise<Response>) {
  try {
    const resposta = await acao()
    resposta.headers.set("Cache-Control", headers["Cache-Control"])
    return resposta
  } catch (error) {
    if (
      error instanceof HttpError ||
      error instanceof VendaError ||
      error instanceof PedidoError
    )
      return responder(
        {
          error: error.message,
          ...(error instanceof ConflitoTransitorio ? { code: error.code } : {}),
        },
        error.status,
      )
    console.error(
      "Falha inesperada em Vendas da Loja.",
      error instanceof Error ? error.name : typeof error,
    )
    return responder(
      {
        error:
          "O sistema não conseguiu confirmar o resultado. Consulte a venda ou repita a mesma tentativa.",
      },
      500,
    )
  }
}

export function opcoesBalcaoHandler(request: Request) {
  return tratar(async () => {
    const ctx = await autorizarVenda(request, "ler")
    if (ctx instanceof Response) return ctx
    const params = new URL(request.url).searchParams
    const busca = validar(z.string().trim().max(100), params.get("busca") ?? "")
    const buscaCliente = validar(
      z.string().trim().max(100),
      params.get("cliente") ?? "",
    )
    const produtos = params.getAll("produto")
    const ids = produtos.length
      ? validar(z.array(idVendaSchema).max(100), produtos)
      : undefined
    return responder(
      await opcoesBalcao(
        ctx,
        busca,
        params.get("financeiro") === "1",
        buscaCliente,
        ids,
      ),
    )
  })
}

export function disponibilidadeBalcaoHandler(request: Request) {
  return tratar(async () => {
    const ctx = await autorizarVenda(request, "ler")
    if (ctx instanceof Response) return ctx
    const params = new URL(request.url).searchParams
    const variacao = params.get("variacao")
    return responder(
      await disponibilidadeBalcao(
        ctx,
        validar(idVendaSchema, params.get("produto")),
        validar(idVendaSchema, params.get("local")),
        variacao === null ? undefined : validar(idVendaSchema, variacao),
      ),
    )
  })
}

export function confirmarBalcaoHandler(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return tratar(async () => {
    const ctx = await autorizarVenda(request, "editar")
    if (ctx instanceof Response) return ctx
    enforceRateLimit(
      request,
      { scope: "vendas:confirmar", limit: 60, windowMs: 60000 },
      String(ctx.idUsuario),
    )
    const id = validar(idVendaSchema, (await context.params).id)
    const chave = validar(
      chaveRecebimento,
      request.headers.get("Idempotency-Key"),
    )
    const input = validar(confirmarBalcaoSchema, await lerJson(request))
    const resultado = await confirmarBalcao(ctx, id, chave, input)
    return responder(resultado.dados)
  })
}

export function resolverTentativaHandler(request: Request) {
  return tratar(async () => {
    const ctx = await autorizarVenda(request, "ler")
    if (ctx instanceof Response) return ctx
    enforceRateLimit(
      request,
      { scope: "vendas:tentativa", limit: 20, windowMs: 60000 },
      String(ctx.idUsuario),
    )
    const { chave } = validar(
      z.strictObject({ chave: chaveRecebimento }),
      await lerJson(request),
    )
    return responder(await resolverTentativa(ctx, chave))
  })
}
