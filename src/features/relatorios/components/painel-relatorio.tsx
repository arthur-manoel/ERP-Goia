"use client"

import { Download, FileSpreadsheet, FileText, FileX } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useAutenticacao } from "@/features/autenticacao/provedor-autenticacao"
import { formatarDataHora, formatarDiaCivil } from "@/lib/formatacao"
import { baixarArquivo, baixarCsv, gerarCsv, nomeArquivo } from "../exportacao"
import { gerarPdf } from "../pdf"
import { descreverFiltros, validarPeriodo } from "../regras"
import {
  filtrosVazios,
  type DefinicaoRelatorio,
  type OpcaoFiltro,
  type ValoresFiltros,
} from "../tipos"
import { FiltrosRelatorio } from "./filtros-relatorio"

const LINHAS_POR_PAGINA = 15

type Props<T> = {
  definicao: DefinicaoRelatorio<T>
  produtos: OpcaoFiltro[]
  setores: OpcaoFiltro[]
  nomeEmpresa: string
}

type Resultado<T> = {
  linhas: T[]
  truncado: boolean
  /** Filtros usados nesta consulta: o CSV e o PDF saem exatamente com eles. */
  filtros: ValoresFiltros
  geradoEm: Date
}

function filtrosIniciais(suportados: ValoresFiltros, temPeriodo: boolean) {
  if (!temPeriodo) return suportados
  const hoje = formatarDiaCivil(new Date())
  // Começa no mês corrente: é o recorte mais comum e evita trazer tudo.
  return { ...suportados, de: `${hoje.slice(0, 7)}-01`, ate: hoje }
}

export function PainelRelatorio<T>({
  definicao,
  produtos,
  setores,
  nomeEmpresa,
}: Props<T>) {
  const { requisitar } = useAutenticacao()
  const [filtros, setFiltros] = useState(() =>
    filtrosIniciais(filtrosVazios, definicao.filtros.includes("periodo")),
  )
  const [inicial] = useState(filtros)
  const exigeOrdem = definicao.filtros.includes("ordem")
  const [resultado, setResultado] = useState<Resultado<T> | null>(null)
  const [carregando, setCarregando] = useState(!exigeOrdem)
  const [erro, setErro] = useState("")
  const [exportando, setExportando] = useState<"csv" | "pdf" | null>(null)
  const [pagina, setPagina] = useState(0)
  const versao = useRef(0)
  const controle = useRef<AbortController | null>(null)

  const gerar = useCallback(
    async (valores: ValoresFiltros) => {
      controle.current?.abort()
      const atual = new AbortController()
      controle.current = atual
      const minhaVersao = ++versao.current
      setCarregando(true)
      setErro("")
      try {
        const busca = await definicao.buscar({
          requisitar,
          filtros: valores,
          signal: atual.signal,
        })
        if (minhaVersao !== versao.current) return
        setResultado({ ...busca, filtros: valores, geradoEm: new Date() })
        setPagina(0)
      } catch (causa) {
        if (minhaVersao !== versao.current || atual.signal.aborted) return
        setErro(
          causa instanceof Error
            ? causa.message
            : "Não foi possível gerar o relatório.",
        )
      } finally {
        if (minhaVersao === versao.current) setCarregando(false)
      }
    },
    [definicao, requisitar],
  )

  useEffect(() => {
    if (!exigeOrdem) void Promise.resolve().then(() => gerar(inicial))
    return () => controle.current?.abort()
  }, [exigeOrdem, gerar, inicial])

  const erroPeriodo = definicao.filtros.includes("periodo")
    ? validarPeriodo(filtros.de, filtros.ate)
    : ""
  const desatualizado =
    resultado !== null &&
    JSON.stringify(resultado.filtros) !== JSON.stringify(filtros)
  const linhas = resultado?.linhas ?? []
  const totalPaginas = Math.max(1, Math.ceil(linhas.length / LINHAS_POR_PAGINA))
  const visiveis = linhas.slice(
    pagina * LINHAS_POR_PAGINA,
    (pagina + 1) * LINHAS_POR_PAGINA,
  )

  function nomesDosFiltros(aplicados: ValoresFiltros) {
    return descreverFiltros(definicao.filtros, aplicados, {
      produto: produtos.find((o) => o.value === aplicados.idProduto)?.label,
      setor: setores.find((o) => o.value === aplicados.idSetor)?.label,
    })
  }

  function exportarCsv() {
    if (!resultado) return
    const dia = formatarDiaCivil(resultado.geradoEm)
    baixarCsv(
      gerarCsv(definicao.colunas, resultado.linhas),
      nomeArquivo(
        resultado.truncado ? `${definicao.titulo} - parcial` : definicao.titulo,
        dia,
        "csv",
      ),
    )
    toast.success("CSV gerado.")
  }

  async function exportarPdf() {
    if (!resultado) return
    setExportando("pdf")
    try {
      const blob = await gerarPdf({
        titulo: definicao.titulo,
        empresa: nomeEmpresa,
        filtros: [
          ...nomesDosFiltros(resultado.filtros),
          ...(resultado.truncado ? ["Resultado parcial"] : []),
        ],
        geradoEm: formatarDataHora(resultado.geradoEm),
        colunas: definicao.colunas,
        linhas: resultado.linhas,
      })
      baixarArquivo(
        blob,
        nomeArquivo(
          definicao.titulo,
          formatarDiaCivil(resultado.geradoEm),
          "pdf",
        ),
      )
      toast.success("PDF gerado.")
    } catch {
      toast.error("Não foi possível gerar o PDF.")
    } finally {
      setExportando(null)
    }
  }

  const podeExportar =
    !carregando && !erro && linhas.length > 0 && exportando === null

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{definicao.titulo}</h2>
        <p className="text-sm text-muted-foreground">{definicao.descricao}</p>
      </div>

      <FiltrosRelatorio
        suportados={definicao.filtros}
        valores={filtros}
        onChange={setFiltros}
        produtos={produtos}
        setores={setores}
        rotuloBusca={definicao.rotuloBusca}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => void gerar(filtros)}
          disabled={
            carregando ||
            erroPeriodo !== "" ||
            (exigeOrdem && !filtros.numeroOrdem.trim())
          }
        >
          Gerar relatório
        </Button>
        <Button
          variant="outline"
          onClick={exportarCsv}
          disabled={!podeExportar}
        >
          <FileSpreadsheet /> Exportar CSV
        </Button>
        <Button
          variant="outline"
          onClick={() => void exportarPdf()}
          disabled={!podeExportar}
        >
          <Download />{" "}
          {exportando === "pdf" ? "Gerando PDF..." : "Exportar PDF"}
        </Button>
        {desatualizado && !carregando && (
          <span className="text-sm text-muted-foreground">
            Filtros alterados: clique em &quot;Gerar relatório&quot; para
            atualizar.
          </span>
        )}
      </div>

      {erroPeriodo && (
        <Alert variant="destructive">
          <AlertDescription>{erroPeriodo}</AlertDescription>
        </Alert>
      )}
      {erro && (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível gerar o relatório</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      {resultado?.truncado && (
        <Alert>
          <AlertTitle>Resultado parcial</AlertTitle>
          <AlertDescription>
            Há mais registros do que o relatório consegue trazer de uma vez.
            Reduza o período ou use mais filtros para ver todos.
          </AlertDescription>
        </Alert>
      )}

      {carregando && resultado === null ? (
        <div role="status" aria-label="Carregando relatório">
          <Skeleton className="h-64 w-full" />
        </div>
      ) : resultado && linhas.length === 0 && !erro ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileX />
            </EmptyMedia>
            <EmptyTitle>Nenhum registro encontrado</EmptyTitle>
            <EmptyDescription>
              Ajuste os filtros e gere o relatório novamente.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : resultado ? (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-busy={carregando}>
              <TableHeader>
                <TableRow>
                  {definicao.colunas.map((coluna) => (
                    <TableHead
                      key={coluna.chave}
                      className={
                        coluna.alinhamento === "direita" ? "text-right" : ""
                      }
                    >
                      {coluna.titulo}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visiveis.map((linha, indice) => (
                  <TableRow key={pagina * LINHAS_POR_PAGINA + indice}>
                    {definicao.colunas.map((coluna) => (
                      <TableCell
                        key={coluna.chave}
                        className={
                          coluna.alinhamento === "direita"
                            ? "text-right tabular-nums"
                            : ""
                        }
                      >
                        {coluna.destacar?.(linha) ? (
                          <Badge variant="destructive">
                            {coluna.texto(linha)}
                          </Badge>
                        ) : (
                          coluna.texto(linha)
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span className="flex items-center gap-1">
              <FileText className="size-4" />
              {linhas.length} {linhas.length === 1 ? "registro" : "registros"} ·
              gerado em {formatarDataHora(resultado.geradoEm)}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={pagina === 0}
                onClick={() => setPagina((p) => Math.max(0, p - 1))}
              >
                Anterior
              </Button>
              <span>
                Página {pagina + 1} de {totalPaginas}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={pagina + 1 >= totalPaginas}
                onClick={() =>
                  setPagina((p) => Math.min(totalPaginas - 1, p + 1))
                }
              >
                Próxima
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
