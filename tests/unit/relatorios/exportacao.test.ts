import { expect, it } from "vitest"
import {
  escaparCelula,
  gerarCsv,
  nomeArquivo,
  protegerFormula,
} from "../../../src/features/relatorios/exportacao"
import type { Coluna } from "../../../src/features/relatorios/tipos"

type Linha = { nome: string; valor: string }
const colunas: Coluna<Linha>[] = [
  { chave: "nome", titulo: "Produto", texto: (l) => l.nome },
  { chave: "valor", titulo: "Valor", texto: (l) => l.valor },
]

it("gera CSV com BOM, separador ponto e vírgula e quebras CRLF", () => {
  const csv = gerarCsv(colunas, [
    { nome: "Camiseta", valor: "R$ 10,50" },
    { nome: "Calça", valor: "-1,001" },
  ])
  expect(csv).toBe("﻿Produto;Valor\r\nCamiseta;R$ 10,50\r\nCalça;-1,001\r\n")
})

it("protege células com ; aspas e quebras de linha", () => {
  expect(escaparCelula("a;b")).toBe('"a;b"')
  expect(escaparCelula('diz "oi"')).toBe('"diz ""oi"""')
  expect(escaparCelula("linha1\nlinha2")).toBe('"linha1\nlinha2"')
  expect(escaparCelula("simples")).toBe("simples")
})

it("neutraliza injeção de fórmula sem quebrar números negativos", () => {
  expect(protegerFormula("=SOMA(A1:A2)")).toBe("'=SOMA(A1:A2)")
  expect(protegerFormula("+55 11 99999-0000")).toBe("'+55 11 99999-0000")
  expect(protegerFormula("@usuario")).toBe("'@usuario")
  expect(protegerFormula("-cmd|calc")).toBe("'-cmd|calc")
  expect(protegerFormula("-1.234,500")).toBe("-1.234,500")
  expect(protegerFormula("-R$ 10,00")).toBe("-R$ 10,00")
  expect(protegerFormula("Camiseta = azul")).toBe("Camiseta = azul")
})

it("monta nome de arquivo sem acentos nem caracteres especiais", () => {
  expect(nomeArquivo("Relatório de estoque", "2026-11-28", "csv")).toBe(
    "relatorio-de-estoque-2026-11-28.csv",
  )
  expect(nomeArquivo("???", "2026-11-28", "pdf")).toBe(
    "relatorio-2026-11-28.pdf",
  )
})

it("gera um PDF real com acentos e várias páginas", async () => {
  const { gerarPdf } = await import("../../../src/features/relatorios/pdf")
  const linhas = Array.from({ length: 120 }, (_, i) => ({
    nome: `Produto açaí ${i + 1}`,
    valor: `${i},500`,
  }))
  const blob = await gerarPdf({
    titulo: "Relatório de estoque",
    empresa: "Empresa Teste Ltda",
    filtros: ["Produto: 12 · Camiseta"],
    geradoEm: "28/11/2026, 10:00",
    colunas: colunas.map((c) => ({
      ...c,
      alinhamento: c.chave === "valor" ? ("direita" as const) : undefined,
    })),
    linhas,
  })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-")
  expect(bytes.length).toBeGreaterThan(2000)
})
