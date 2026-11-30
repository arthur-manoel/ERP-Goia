import type { Coluna } from "./tipos"

export type OpcoesPdf<T> = {
  titulo: string
  empresa: string
  /** Uma linha por filtro aplicado, ex.: "Período: 01/11/2026 a 28/11/2026". */
  filtros: string[]
  geradoEm: string
  colunas: Coluna<T>[]
  linhas: T[]
}

/**
 * Monta o PDF no navegador. As bibliotecas são carregadas só no clique, para não
 * pesar no restante do sistema. A fonte padrão (Helvetica) cobre os acentos do
 * português.
 */
export async function gerarPdf<T>(opcoes: OpcoesPdf<T>): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ])
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" })
  const margem = 36

  doc.setFontSize(16)
  doc.text(opcoes.titulo, margem, 40)
  doc.setFontSize(9)
  doc.setTextColor(90)
  const cabecalho = [
    `Empresa: ${opcoes.empresa}`,
    ...opcoes.filtros,
    `Gerado em: ${opcoes.geradoEm}`,
  ]
  cabecalho.forEach((linha, indice) =>
    doc.text(linha, margem, 58 + indice * 12),
  )
  doc.setTextColor(0)

  autoTable(doc, {
    startY: 62 + cabecalho.length * 12,
    margin: { left: margem, right: margem, bottom: 40 },
    head: [opcoes.colunas.map((coluna) => coluna.titulo)],
    body: opcoes.linhas.map((linha) =>
      opcoes.colunas.map((coluna) => coluna.texto(linha)),
    ),
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    columnStyles: Object.fromEntries(
      opcoes.colunas.flatMap((coluna, indice) =>
        coluna.alinhamento === "direita"
          ? [[indice, { halign: "right" as const }]]
          : [],
      ),
    ),
    didParseCell: (dados) => {
      if (
        dados.section === "head" &&
        opcoes.colunas[dados.column.index]?.alinhamento === "direita"
      )
        dados.cell.styles.halign = "right"
    },
  })

  const total = doc.getNumberOfPages()
  const largura = doc.internal.pageSize.getWidth()
  const altura = doc.internal.pageSize.getHeight()
  doc.setFontSize(8)
  doc.setTextColor(110)
  for (let pagina = 1; pagina <= total; pagina++) {
    doc.setPage(pagina)
    doc.text(`Página ${pagina} de ${total}`, largura - margem, altura - 20, {
      align: "right",
    })
  }
  return doc.output("blob")
}
