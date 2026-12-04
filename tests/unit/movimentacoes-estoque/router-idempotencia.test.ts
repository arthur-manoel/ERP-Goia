import { beforeEach, expect, it, vi } from "vitest"
import { ConflitoTransitorio } from "@/lib/api/errors"
import { autorizar } from "@/modules/movimentacoes-estoque/movimentacoes-estoque.authorization"
import { confirmarMovimento } from "@/modules/movimentacoes-estoque/confirmacao"
import { movimentar } from "@/modules/movimentacoes-estoque/movimentacoes-estoque.repository"
import { entradaHandler } from "@/modules/movimentacoes-estoque/router"

vi.mock(
  "@/modules/movimentacoes-estoque/movimentacoes-estoque.authorization",
  () => ({ autorizar: vi.fn() }),
)
vi.mock("@/modules/movimentacoes-estoque/confirmacao", () => ({
  confirmarMovimento: vi.fn(),
}))
vi.mock(
  "@/modules/movimentacoes-estoque/movimentacoes-estoque.repository",
  () => ({ movimentar: vi.fn(), consultarSaldo: vi.fn() }),
)

const ctx = { idEmpresa: 10, idUsuario: 5 }
const dados = {
  idProduto: 1,
  idLocalEstoque: 2,
  idSetor: 3,
  quantidade: "1.000",
  observacao: "Conferência de estoque",
}
const movimento = { idMovimentacao: 7 }
function request(chave?: string, body = JSON.stringify(dados)) {
  return new Request("http://localhost/api/estoque/entradas", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(chave ? { "Idempotency-Key": chave } : {}),
    },
    body,
  })
}
beforeEach(() => {
  vi.mocked(autorizar).mockResolvedValue(ctx)
})

it.each([true, false])(
  "preserva confirmação idempotente (nova=%s)",
  async (criado) => {
    vi.mocked(confirmarMovimento).mockResolvedValue({
      criado,
      dados: { confirmada: true, movimento },
    } as Awaited<ReturnType<typeof confirmarMovimento>>)
    const resposta = await entradaHandler(request("estoque-chave-001"))
    expect(resposta.status).toBe(criado ? 201 : 200)
    expect(await resposta.json()).toEqual(movimento)
    expect(confirmarMovimento).toHaveBeenCalledWith(
      ctx,
      "estoque-chave-001",
      dados,
      "entrada",
    )
    expect(movimentar).not.toHaveBeenCalled()
  },
)

it("preserva a recusa definitiva usada pela recuperação", async () => {
  vi.mocked(confirmarMovimento).mockResolvedValue({
    criado: false,
    dados: { confirmada: false, status: 409, mensagem: "Saldo insuficiente." },
  })
  const resposta = await entradaHandler(request("estoque-chave-001"))
  expect(resposta.status).toBe(409)
  expect(await resposta.json()).toEqual({
    error: "Saldo insuficiente.",
    code: "ESTOQUE_RECUSADO",
  })
})

it("distingue conflito transitório de recusa definitiva", async () => {
  vi.mocked(confirmarMovimento).mockRejectedValue(
    new ConflitoTransitorio("Repita a mesma chave."),
  )
  const resposta = await entradaHandler(request("estoque-chave-001"))
  expect(resposta.status).toBe(409)
  expect(await resposta.json()).toEqual({
    error: "Repita a mesma chave.",
    code: "CONFLITO_TRANSITORIO",
  })
})

it("mantém a escrita sem chave para consumidores existentes", async () => {
  vi.mocked(movimentar).mockResolvedValue(
    movimento as Awaited<ReturnType<typeof movimentar>>,
  )
  const resposta = await entradaHandler(request())
  expect(resposta.status).toBe(201)
  expect(await resposta.json()).toEqual(movimento)
  expect(movimentar).toHaveBeenCalledWith(ctx, dados, "entrada")
  expect(confirmarMovimento).not.toHaveBeenCalled()
})

it("limita o JSON antes de confirmar ou movimentar", async () => {
  const resposta = await entradaHandler(
    request(
      "estoque-chave-001",
      JSON.stringify({ ...dados, observacao: "x".repeat(65536) }),
    ),
  )
  expect(resposta.status).toBe(400)
  expect((await resposta.json()).error).toContain("64 KiB")
  expect(confirmarMovimento).not.toHaveBeenCalled()
  expect(movimentar).not.toHaveBeenCalled()
})
