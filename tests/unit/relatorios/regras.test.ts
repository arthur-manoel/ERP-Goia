import { expect, it } from "vitest"
import {
  descreverFiltros,
  descreverPeriodo,
  filtrarVendasPorProduto,
  formatarDiaIso,
  validarPeriodo,
} from "../../../src/features/relatorios/regras"
import { filtrosVazios } from "../../../src/features/relatorios/tipos"

it("formata dia ISO sem depender de fuso horário", () => {
  expect(formatarDiaIso("2026-11-01")).toBe("01/11/2026")
  expect(formatarDiaIso("qualquer")).toBe("qualquer")
})

it("valida o período", () => {
  expect(validarPeriodo("2026-11-01", "2026-11-30")).toBe("")
  expect(validarPeriodo("", "")).toBe("")
  expect(validarPeriodo("2026-11-01", "")).toBe("")
  expect(validarPeriodo("2026-12-01", "2026-11-30")).not.toBe("")
  expect(validarPeriodo("01/11/2026", "")).not.toBe("")
})

it("descreve o período aberto dos dois lados", () => {
  expect(descreverPeriodo("2026-11-01", "2026-11-30")).toBe(
    "01/11/2026 a 30/11/2026",
  )
  expect(descreverPeriodo("2026-11-01", "")).toBe("a partir de 01/11/2026")
  expect(descreverPeriodo("", "2026-11-30")).toBe("até 30/11/2026")
  expect(descreverPeriodo("", "")).toBe("todo o histórico")
})

it("lista só os filtros que o relatório aceita e que foram preenchidos", () => {
  const valores = {
    ...filtrosVazios,
    de: "2026-11-01",
    ate: "2026-11-30",
    idProduto: "7",
    idSetor: "3",
    busca: "  azul ",
  }
  expect(
    descreverFiltros(["produto", "busca"], valores, { produto: "Camiseta" }),
  ).toEqual(["Produto: Camiseta", "Busca: azul"])
  expect(descreverFiltros(["periodo", "setor"], valores, {})).toEqual([
    "Período: 01/11/2026 a 30/11/2026",
    "Setor: 3",
  ])
  expect(descreverFiltros(["produto"], filtrosVazios, {})).toEqual([])
})

it("filtra vendas pelo produto de qualquer item", () => {
  const vendas = [
    { id: 1, items: [{ idProduto: 1 }, { idProduto: 2 }] },
    { id: 2, items: [{ idProduto: 3 }] },
  ]
  expect(filtrarVendasPorProduto(vendas, "2").map((v) => v.id)).toEqual([1])
  expect(filtrarVendasPorProduto(vendas, "")).toBe(vendas)
  expect(filtrarVendasPorProduto(vendas, "99")).toEqual([])
})
