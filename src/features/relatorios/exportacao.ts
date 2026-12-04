import type { Coluna } from "./tipos"

// Células que começam assim são lidas como fórmula pelo Excel/Calc.
const INICIO_DE_FORMULA = /^[=+@\t\r]/
// Números e moedas negativas ("-1,001", "-R$ 10,00") são valores, não fórmulas.
const NEGATIVO_NUMERICO = /^-(R\$\s?)?[\d.,]+$/

/** Neutraliza injeção de fórmula em planilhas prefixando um apóstrofo. */
export function protegerFormula(texto: string) {
  if (INICIO_DE_FORMULA.test(texto)) return `'${texto}`
  if (texto.startsWith("-") && !NEGATIVO_NUMERICO.test(texto))
    return `'${texto}`
  return texto
}

export function escaparCelula(valor: string) {
  const texto = protegerFormula(valor)
  return /[;"\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

/**
 * CSV para o Excel em português: separador ";", quebra CRLF e BOM UTF-8 para os
 * acentos abrirem corretamente.
 */
export function gerarCsv<T>(colunas: Coluna<T>[], linhas: T[]) {
  const cabecalho = colunas.map((coluna) => escaparCelula(coluna.titulo))
  const corpo = linhas.map((linha) =>
    colunas.map((coluna) => escaparCelula(coluna.texto(linha))).join(";"),
  )
  return `﻿${[cabecalho.join(";"), ...corpo].join("\r\n")}\r\n`
}

/** "Relatório de estoque" + "2026-11-28" -> "relatorio-de-estoque-2026-11-28.csv" */
export function nomeArquivo(
  titulo: string,
  dia: string,
  extensao: "csv" | "pdf",
) {
  const base = titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return `${base || "relatorio"}-${dia}.${extensao}`
}

/** Dispara o download no navegador. Só funciona no cliente. */
export function baixarArquivo(conteudo: Blob, nome: string) {
  const url = URL.createObjectURL(conteudo)
  const link = document.createElement("a")
  link.href = url
  link.download = nome
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function baixarCsv(texto: string, nome: string) {
  baixarArquivo(new Blob([texto], { type: "text/csv;charset=utf-8" }), nome)
}
