import type { FiltroId, ValoresFiltros } from "./tipos"

const DIA_ISO = /^\d{4}-\d{2}-\d{2}$/

/** "2026-11-28" -> "28/11/2026", sem passar por Date (evita erro de fuso). */
export function formatarDiaIso(dia: string) {
  if (!DIA_ISO.test(dia)) return dia
  const [ano, mes, diaMes] = dia.split("-")
  return `${diaMes}/${mes}/${ano}`
}

/** Devolve a mensagem de erro do período, ou "" quando está válido. */
export function validarPeriodo(de: string, ate: string) {
  if ((de && !DIA_ISO.test(de)) || (ate && !DIA_ISO.test(ate)))
    return "Informe datas válidas."
  if (de && ate && de > ate)
    return "O início do período não pode ser posterior ao fim."
  return ""
}

/** Texto do período para o cabeçalho do PDF, ex.: "01/11/2026 a 28/11/2026". */
export function descreverPeriodo(de: string, ate: string) {
  if (de && ate) return `${formatarDiaIso(de)} a ${formatarDiaIso(ate)}`
  if (de) return `a partir de ${formatarDiaIso(de)}`
  if (ate) return `até ${formatarDiaIso(ate)}`
  return "todo o histórico"
}

type Nomes = { produto?: string; setor?: string }

/** Uma linha por filtro que o relatório aceita e que foi preenchido. */
export function descreverFiltros(
  suportados: FiltroId[],
  valores: ValoresFiltros,
  nomes: Nomes,
) {
  const linhas: string[] = []
  if (suportados.includes("periodo"))
    linhas.push(`Período: ${descreverPeriodo(valores.de, valores.ate)}`)
  if (suportados.includes("produto") && valores.idProduto)
    linhas.push(`Produto: ${nomes.produto ?? valores.idProduto}`)
  if (suportados.includes("setor") && valores.idSetor)
    linhas.push(`Setor: ${nomes.setor ?? valores.idSetor}`)
  if (suportados.includes("ordem") && valores.numeroOrdem.trim())
    linhas.push(`Ordem de produção: ${valores.numeroOrdem.trim()}`)
  if (suportados.includes("busca") && valores.busca.trim())
    linhas.push(`Busca: ${valores.busca.trim()}`)
  return linhas
}

/** Mantém só as vendas que têm o produto escolhido em algum item. */
export function filtrarVendasPorProduto<
  V extends { items: { idProduto: number }[] },
>(vendas: V[], idProduto: string) {
  if (!idProduto) return vendas
  const id = Number(idProduto)
  return vendas.filter((venda) =>
    venda.items.some((item) => item.idProduto === id),
  )
}
