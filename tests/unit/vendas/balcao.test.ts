import { describe, expect, it } from "vitest"
import { confirmarBalcaoSchema } from "@/modules/vendas/vendas.balcao.schema"
import { solicitarBalcaoSchema } from "@/modules/cancelamentos/cancelamentos.schema"

const confirmacao = {
  versao: "2026-12-03T15:20:05.000Z",
  idLocal: 1,
  idCategoria: 2,
  pagamentos: [
    { valor: "19.90", idContaBancaria: 1, formaPagamento: "PIX" },
    { valor: "10.00", idContaBancaria: 2, formaPagamento: "DINHEIRO" },
  ],
}

describe("contrato de Vendas da Loja", () => {
  it("aceita pagamentos divididos e vencimentos civis", () => {
    expect(
      confirmarBalcaoSchema.safeParse({
        ...confirmacao,
        prazo: { idCondicao: 1, vencimentos: ["2026-12-30", "2027-01-29"] },
      }).success,
    ).toBe(true)
  })
  it("rejeita estado, data de baixa, total e quantidade de pagamento informados pelo cliente", () => {
    expect(
      confirmarBalcaoSchema.safeParse({
        ...confirmacao,
        status: "ENTREGUE",
        total: 1,
      }).success,
    ).toBe(false)
    expect(
      confirmarBalcaoSchema.safeParse({
        ...confirmacao,
        pagamentos: [{ ...confirmacao.pagamentos[0], data: "2026-12-03" }],
      }).success,
    ).toBe(false)
    expect(
      confirmarBalcaoSchema.safeParse({
        ...confirmacao,
        pagamentos: [{ ...confirmacao.pagamentos[0], valor: "1.999" }],
      }).success,
    ).toBe(false)
  })
  it("rejeita cancelamento vazio e quantidade de devolução negativa", () => {
    const pedido = { motivo: "Produto não serviu", hashEstado: "a".repeat(64) }
    expect(
      solicitarBalcaoSchema.safeParse({ ...pedido, itens: [] }).success,
    ).toBe(false)
    expect(
      solicitarBalcaoSchema.safeParse({
        ...pedido,
        itens: [{ idItem: 1, quantidade: "-0.100" }],
      }).success,
    ).toBe(false)
    expect(
      solicitarBalcaoSchema.safeParse({
        ...pedido,
        itens: [{ idItem: 1, quantidade: "0.100" }],
      }).success,
    ).toBe(true)
  })
})
