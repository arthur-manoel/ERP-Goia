import { expect, it, vi } from "vitest"
import { relatorioComprasFornecedor } from "@/features/relatorios/compras-fornecedor"
import { relatorioConsumoOp } from "@/features/relatorios/consumo-op"
import { relatorioEstoqueValorizado } from "@/features/relatorios/estoque-valorizado"
import { filtrosVazios } from "@/features/relatorios/tipos"

const signal = new AbortController().signal
const pagina = { paginacao: { totalPaginas: 1, totalRegistros: 2 } }

it("cruza estoque por produto e local, incluindo saldo zero e mínimo não publicado", async () => {
  const produto = { id: 1, nome: "Tecido", codigo: "T", unidade: "M" }
  const dados = [3, 4].map((id) => ({
    produto,
    localEstoque: { id, nome: "Depósito " + id },
    quantidadeFisica: "0.000",
    quantidadeReservada: "0.000",
    quantidadeDisponivel: "0.000",
  }))
  const requisitar = vi.fn(async (url: string) => {
    if (url.startsWith("/api/relatorios/estoque/produtos"))
      return Response.json({ ...pagina, dados })
    if (url.startsWith("/api/estoque?"))
      return Response.json({
        ...pagina,
        dados: dados.toReversed().map((l) => ({
          ...l,
          setor: { nome: "Setor " + l.localEstoque.id },
        })),
      })
    if (url === "/api/estoque-minimo")
      return Response.json({
        posicoes: [{ idProduto: 1, idLocalEstoque: 3, minimo: "2.000" }],
      })
    throw new Error("Rota inesperada.")
  })
  const resultado = await relatorioEstoqueValorizado.buscar({
    requisitar,
    filtros: filtrosVazios,
    signal,
  })
  expect(
    resultado.linhas.map(({ setor, minimo, abaixo }) => ({
      setor,
      minimo,
      abaixo,
    })),
  ).toEqual([
    { setor: "Setor 3", minimo: "2.000", abaixo: true },
    { setor: "Setor 4", minimo: null, abaixo: false },
  ])
  expect(
    relatorioEstoqueValorizado.colunas
      .find((c) => c.chave === "valor")
      ?.texto(resultado.linhas[0]),
  ).toBe("Indisponível")
})

it("soma o snapshot da OP por insumo e compara com o registro real sem converter ausências em zero", async () => {
  const requisitar = vi
    .fn()
    .mockImplementationOnce(async () => Response.json({}))
    .mockImplementationOnce(async () =>
      Response.json({
        success: true,
        data: {
          rows: [
            { id: 9, numero: "OP-10" },
            { id: 5, numero: "OP-1" },
          ],
          totalPages: 1,
        },
      }),
    )
    .mockImplementationOnce(async () =>
      Response.json({
        success: true,
        data: {
          id: 5,
          numero: "OP-1",
          ordem_producao_consumo_planejado: [
            {
              id_materia_prima: 1,
              quantidade_necessaria: "1.2",
              produtos: { nome: "Tecido", unidade: "M" },
            },
            {
              id_materia_prima: 1,
              quantidade_necessaria: "2.7",
              produtos: { nome: "Tecido", unidade: "M" },
            },
            {
              id_materia_prima: 3,
              quantidade_necessaria: "5",
              produtos: { nome: "Botão", unidade: "UN" },
            },
          ],
          necessidade_producao: [
            { id_produto: 1, quantidade_consumida: "3.1" },
            { id_produto: 2, quantidade_consumida: "1.0" },
          ],
        },
      }),
    )
  const { linhas } = await relatorioConsumoOp.buscar({
    requisitar,
    filtros: { ...filtrosVazios, numeroOrdem: "OP-1" },
    signal,
  })
  expect(requisitar).toHaveBeenLastCalledWith(
    "/api/ordem_producao/5/operacao",
    { signal },
  )
  expect(linhas).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        nome: "Tecido",
        previsto: BigInt(3900),
        real: BigInt(3100),
      }),
      expect.objectContaining({
        nome: "Botão",
        previsto: BigInt(5000),
        real: null,
      }),
      expect.objectContaining({
        nome: "Insumo #2",
        previsto: null,
        real: BigInt(1000),
      }),
    ]),
  )
  const tecido = linhas.find((l) => l.nome === "Tecido")!
  expect(
    relatorioConsumoOp.colunas
      .find((c) => c.chave === "diferenca")
      ?.texto(tecido),
  ).toBe("-0,800")
})

it("agrupa compras por fornecedor e mantém saldos de unidades distintas", async () => {
  const compra = (id: number, status: string) => ({
    id,
    dataEmissao: "2026-12-01",
    status,
    fornecedor: { id: 3, nome: "Fornecedor A" },
  })
  const requisitar = vi.fn(async (url: string) => {
    if (url.startsWith("/api/relatorios")) return Response.json({})
    if (url.includes("status=EMITIDA"))
      return Response.json({ ...pagina, compras: [compra(1, "EMITIDA")] })
    if (url.includes("status=ENTREGUE"))
      return Response.json({ ...pagina, compras: [compra(2, "ENTREGUE")] })
    if (url.endsWith("/1"))
      return Response.json({
        compra: {
          ...compra(1, "EMITIDA"),
          valorTotal: "21.70",
          recebimento: "PARCIAL",
          itens: [
            { unidade: "M", quantidade: "3.0", quantidadeRecebida: "0.2" },
          ],
        },
      })
    return Response.json({
      compra: {
        ...compra(2, "ENTREGUE"),
        valorTotal: "5.25",
        recebimento: "TOTAL",
        itens: [{ unidade: "UN", quantidade: "7", quantidadeRecebida: "7" }],
      },
    })
  })
  const { linhas, truncado } = await relatorioComprasFornecedor.buscar({
    requisitar,
    signal,
    filtros: {
      ...filtrosVazios,
      de: "2026-12-01",
      ate: "2026-12-07",
      busca: "Fornecedor A",
    },
  })
  expect(requisitar.mock.calls[1][0]).toContain(
    "de=2026-12-01&ate=2026-12-07&busca=Fornecedor+A",
  )
  expect(truncado).toBe(false)
  expect(linhas).toHaveLength(1)
  expect(linhas[0]).toMatchObject({
    nome: "Fornecedor A",
    compras: 2,
    pendentes: 1,
    valor: BigInt(26950),
  })
  expect(linhas[0].unidades).toEqual(
    new Map([
      ["M", { comprada: BigInt(3000), pendente: BigInt(2800) }],
      ["UN", { comprada: BigInt(7000), pendente: BigInt(0) }],
    ]),
  )
})

it("não consulta ordens nem compras quando a entrada de relatórios recusa acesso", async () => {
  for (const relatorio of [relatorioConsumoOp, relatorioComprasFornecedor]) {
    const requisitar = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: "Acesso negado aos relatórios." },
          { status: 403 },
        ),
      )
    await expect(
      relatorio.buscar({
        requisitar,
        signal,
        filtros: { ...filtrosVazios, numeroOrdem: "OP-1" },
      }),
    ).rejects.toThrow("Acesso negado aos relatórios.")
    expect(requisitar).toHaveBeenCalledTimes(1)
  }
})
