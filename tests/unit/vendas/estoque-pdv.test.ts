import { beforeEach, describe, expect, it, vi } from "vitest"
import { Prisma } from "@/generated/prisma/client"
import { db } from "../../helpers/prisma"
import { editarVenda } from "@/modules/vendas/vendas.service"
import { bloquearProdutoEstoque } from "@/modules/estoque/estoque.livro"
import { movimentarNaTransacao } from "@/modules/movimentacoes-estoque/movimentacoes-estoque.repository"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/prisma", async () => {
  const { db } = await import("../../helpers/prisma")
  return { prisma: db }
})
vi.mock("@/lib/prisma-concorrencia", () => ({
  disputaPersistencia: () => false,
}))
vi.mock("@/modules/estoque/estoque.livro", () => ({
  bloquearProdutoEstoque: vi.fn(),
}))
vi.mock(
  "@/modules/movimentacoes-estoque/movimentacoes-estoque.repository",
  () => ({
    movimentarNaTransacao: vi.fn(),
  }),
)

const decimal = (value: string | number) => new Prisma.Decimal(value)
const contexto = { idEmpresa: 7, idUsuario: 3, idUsuarioEmpresa: 9 }

function item() {
  return {
    id: 101,
    id_empresa: contexto.idEmpresa,
    id_produto: 5,
    id_cor: null,
    id_tamanho: null,
    quantidade: decimal(2),
    valor_unitario: decimal(10),
    valor_total: decimal(20),
    produtos: {
      nome: "Produto de teste",
      codigo: "P-5",
      controla_estoque: true,
      produto_variacoes: [],
    },
    cores: null,
    tamanhos: null,
  }
}

function venda(status: "RASCUNHO" | "CONFIRMADA" = "RASCUNHO") {
  return {
    id: 55,
    id_empresa: contexto.idEmpresa,
    id_cliente: null,
    id_pedido_cliente: null,
    id_usuario: contexto.idUsuario,
    numero: "PDV-TESTE-55",
    status,
    data_venda: new Date("2026-12-03T12:00:00Z"),
    valor_subtotal: decimal(20),
    valor_desconto: decimal(0),
    valor_frete: decimal(0),
    valor_acrescimo: decimal(0),
    valor_total: decimal(20),
    item_venda: [item()],
    historico_status: [],
    clientes: null,
    pedido_cliente: null,
  }
}

function posicao(idLocal: number, quantidade: string, reservada = "0") {
  return {
    id: idLocal,
    id_local_estoque: idLocal,
    id_setor: 30 + idLocal,
    quantidade: decimal(quantidade),
    quantidade_reservada: decimal(reservada),
    estoque_variacao: [],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  db.$transaction.mockImplementation(async (executar) => executar(db as never))
  db.venda.findFirst.mockResolvedValue(venda())
  db.venda.update.mockImplementation(async ({ data }) => ({
    ...venda(data.status),
    item_venda: [item()],
  }))
  db.pedido_cliente_fechamento.count.mockResolvedValue(0)
  db.contas_receber.count.mockResolvedValue(0)
  db.reserva_estoque.count.mockResolvedValue(0)
  db.venda_parcelas.count.mockResolvedValue(0)
  db.estoque.findMany.mockResolvedValue([
    posicao(11, "1"),
    posicao(12, "1"),
  ] as never)
  db.movimentacao_estoque.findMany.mockResolvedValue([])
  vi.mocked(movimentarNaTransacao).mockResolvedValue({} as never)
})

describe("baixa de estoque do PDV", () => {
  it("baixa a quantidade entre locais ativos ao confirmar a venda", async () => {
    const resultado = await editarVenda(contexto, 55, { status: "CONFIRMADA" })

    expect(resultado.status).toBe("CONFIRMADA")
    expect(bloquearProdutoEstoque).toHaveBeenCalledWith(
      expect.anything(),
      contexto,
      5,
    )
    expect(movimentarNaTransacao).toHaveBeenCalledTimes(2)
    expect(movimentarNaTransacao).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      contexto,
      expect.objectContaining({
        idProduto: 5,
        idLocalEstoque: 11,
        idSetor: 41,
        quantidade: "1.000",
      }),
      "saida",
      expect.objectContaining({ tipo: "SAIDA_VENDA", nome: "PDV", id: 55 }),
    )
    expect(movimentarNaTransacao).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      contexto,
      expect.objectContaining({
        idProduto: 5,
        idLocalEstoque: 12,
        idSetor: 42,
        quantidade: "1.000",
      }),
      "saida",
      expect.objectContaining({ tipo: "SAIDA_VENDA", nome: "PDV", id: 55 }),
    )
  })

  it("não confirma uma venda quando o saldo disponível é insuficiente", async () => {
    db.estoque.findMany.mockResolvedValue([posicao(11, "1", "0.5")] as never)

    await expect(
      editarVenda(contexto, 55, { status: "CONFIRMADA" }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("Estoque insuficiente"),
    })
    expect(movimentarNaTransacao).toHaveBeenCalledTimes(1)
  })

  it("estorna na posição original quando cancela uma venda confirmada", async () => {
    db.venda.findFirst.mockResolvedValue(venda("CONFIRMADA"))
    db.movimentacao_estoque.findMany.mockResolvedValue([
      {
        id: 800,
        id_empresa: contexto.idEmpresa,
        id_produto: 5,
        id_local_estoque: 11,
        id_setor: 41,
        id_variacao: null,
        tipo: "SAIDA_VENDA",
        quantidade: decimal(2),
        valor_total: decimal(20),
      },
    ] as never)

    const resultado = await editarVenda(contexto, 55, { status: "CANCELADA" })

    expect(resultado.status).toBe("CANCELADA")
    expect(movimentarNaTransacao).toHaveBeenCalledWith(
      expect.anything(),
      contexto,
      expect.objectContaining({
        idProduto: 5,
        idLocalEstoque: 11,
        idSetor: 41,
        quantidade: "2.000",
      }),
      "entrada",
      expect.objectContaining({
        tipo: "AJUSTE_ENTRADA",
        nome: "PDV_CANCELAMENTO",
        id: 55,
      }),
    )
  })
})
