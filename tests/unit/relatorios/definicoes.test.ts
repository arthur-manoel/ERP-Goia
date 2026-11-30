import { expect, it, vi } from "vitest"
import {
  relatorioEstoque,
  relatorioVendas,
  type LinhaEstoque,
  type LinhaVenda,
} from "../../../src/features/relatorios/definicoes"
import { filtrosVazios } from "../../../src/features/relatorios/tipos"

const sinal = new AbortController().signal
const resposta = (corpo: unknown, ok = true) =>
  ({ ok, status: ok ? 200 : 500, json: async () => corpo }) as Response

const linhaEstoque = (id: number): LinhaEstoque => ({
  localEstoque: { id: 1, nome: "Depósito" },
  produto: { id, codigo: `P${id}`, nome: `Produto ${id}`, unidade: "UN" },
  quantidadeFisica: "10.000",
  quantidadeReservada: "2.500",
  quantidadeDisponivel: "7.500",
  atualizadoEm: "2026-11-20T15:30:00.000Z",
})

it("estoque percorre todas as páginas e envia produto, setor e busca", async () => {
  const requisitar = vi
    .fn()
    .mockResolvedValueOnce(
      resposta({
        dados: [linhaEstoque(1)],
        paginacao: { totalPaginas: 2, totalRegistros: 2 },
      }),
    )
    .mockResolvedValueOnce(
      resposta({
        dados: [linhaEstoque(2)],
        paginacao: { totalPaginas: 2, totalRegistros: 2 },
      }),
    )
  const resultado = await relatorioEstoque.buscar({
    requisitar,
    signal: sinal,
    filtros: {
      ...filtrosVazios,
      idProduto: "5",
      idSetor: "3",
      busca: " tecido ",
    },
  })
  expect(resultado.linhas.map((l) => l.produto.id)).toEqual([1, 2])
  expect(resultado.truncado).toBe(false)
  const primeira = new URL(`http://x${requisitar.mock.calls[0][0]}`)
  expect(primeira.pathname).toBe("/api/relatorios/estoque/produtos")
  expect(primeira.searchParams.get("id_produto")).toBe("5")
  expect(primeira.searchParams.get("id_setor")).toBe("3")
  expect(primeira.searchParams.get("busca")).toBe("tecido")
  expect(primeira.searchParams.get("limite")).toBe("100")
  expect(
    new URL(`http://x${requisitar.mock.calls[1][0]}`).searchParams.get(
      "pagina",
    ),
  ).toBe("2")
})

it("estoque avisa quando passa do teto de páginas", async () => {
  const requisitar = vi.fn().mockResolvedValue(
    resposta({
      dados: [linhaEstoque(1)],
      paginacao: { totalPaginas: 80, totalRegistros: 8000 },
    }),
  )
  const resultado = await relatorioEstoque.buscar({
    requisitar,
    signal: sinal,
    filtros: filtrosVazios,
  })
  expect(requisitar).toHaveBeenCalledTimes(50)
  expect(resultado.truncado).toBe(true)
})

it("propaga o erro da API", async () => {
  const requisitar = vi
    .fn()
    .mockResolvedValue(resposta({ error: "Sem permissão." }, false))
  await expect(
    relatorioEstoque.buscar({
      requisitar,
      signal: sinal,
      filtros: filtrosVazios,
    }),
  ).rejects.toThrow()
})

const venda = (id: number, idProduto: number): LinhaVenda => ({
  id,
  numero: `PDV-${id}`,
  data: "2026-11-10T13:00:00.000Z",
  cliente: null,
  pedido: "—",
  status: "FATURADA",
  subtotal: "100.00",
  desconto: "10.00",
  frete: "0.00",
  acrescimo: "0.00",
  total: "90.00",
  items: [{ idProduto }],
})

it("vendas envia o período, filtra por produto na tela e formata as colunas", async () => {
  const requisitar = vi
    .fn()
    .mockResolvedValue(resposta({ dados: [venda(1, 7), venda(2, 8)] }))
  const resultado = await relatorioVendas.buscar({
    requisitar,
    signal: sinal,
    filtros: {
      ...filtrosVazios,
      de: "2026-11-01",
      ate: "2026-11-30",
      idProduto: "7",
    },
  })
  const url = new URL(`http://x${requisitar.mock.calls[0][0]}`)
  expect(url.pathname).toBe("/api/vendas")
  expect(url.searchParams.get("de")).toBe("2026-11-01")
  expect(url.searchParams.get("ate")).toBe("2026-11-30")
  expect(resultado.linhas).toHaveLength(1)
  const textos = relatorioVendas.colunas.map((c) =>
    c.texto(resultado.linhas[0]),
  )
  expect(textos[0]).toBe("PDV-1")
  expect(textos[2]).toBe("Consumidor final")
  expect(textos[4]).toBe("Faturada")
  expect(textos[9]).toMatch(/90,00/)
})

it("vendas marca como parcial quando a API atinge o limite de 200", async () => {
  const dados = Array.from({ length: 200 }, (_, i) => venda(i + 1, 1))
  const requisitar = vi.fn().mockResolvedValue(resposta({ dados }))
  const resultado = await relatorioVendas.buscar({
    requisitar,
    signal: sinal,
    filtros: filtrosVazios,
  })
  expect(resultado.truncado).toBe(true)
})
