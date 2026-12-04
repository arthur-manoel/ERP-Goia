"use client"

import { useEffect, useState } from "react"
import {
  mensagemErro,
  useAutenticacao,
} from "@/features/autenticacao/provedor-autenticacao"
import type { OpcaoFiltro } from "./tipos"

type Opcoes = {
  idEmpresa: number
  produtos: OpcaoFiltro[]
  setores: OpcaoFiltro[]
  erro: string
}

const LIMITE = 100

/** Carrega produtos e setores da empresa selecionada para os filtros. */
export function useOpcoesFiltros() {
  const { estado, empresa, requisitar } = useAutenticacao()
  const idEmpresa = empresa?.id
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null)

  useEffect(() => {
    if (estado !== "autenticado" || idEmpresa === undefined) return
    const controle = new AbortController()
    void Promise.resolve().then(async () => {
      const [produtos, setores] = await Promise.allSettled([
        listarProdutos(requisitar, idEmpresa, controle.signal),
        listarSetores(requisitar, controle.signal),
      ])
      if (controle.signal.aborted) return
      const falhas = [produtos, setores].filter(
        (resultado) => resultado.status === "rejected",
      )
      setOpcoes({
        idEmpresa,
        produtos: produtos.status === "fulfilled" ? produtos.value : [],
        setores: setores.status === "fulfilled" ? setores.value : [],
        erro: falhas.length
          ? "Não foi possível carregar todas as opções de filtro."
          : "",
      })
    })
    return () => controle.abort()
  }, [estado, idEmpresa, requisitar])

  // Opções de outra empresa nunca aparecem depois de trocar a seleção.
  const atuais = opcoes?.idEmpresa === idEmpresa ? opcoes : null
  return {
    carregando: atuais === null,
    produtos: atuais?.produtos ?? [],
    setores: atuais?.setores ?? [],
    erro: atuais?.erro ?? "",
  }
}

type Requisicao = ReturnType<typeof useAutenticacao>["requisitar"]

async function listarProdutos(
  requisitar: Requisicao,
  idEmpresa: number,
  signal: AbortSignal,
) {
  const opcoes: OpcaoFiltro[] = []
  let totalPaginas = 1
  for (let pagina = 1; pagina <= totalPaginas; pagina++) {
    const parametros = new URLSearchParams({
      id_empresa: String(idEmpresa),
      status: "ATIVO",
      page: String(pagina),
      limit: String(LIMITE),
    })
    const resposta = await requisitar(`/api/produtos?${parametros}`, { signal })
    if (!resposta.ok) throw new Error(await mensagemErro(resposta))
    const corpo = (await resposta.json()) as {
      data: {
        rows: { id: number; nome: string; codigo: string }[]
        totalPages: number
      }
    }
    for (const produto of corpo.data.rows)
      opcoes.push({
        value: String(produto.id),
        label: `${produto.codigo} - ${produto.nome}`,
      })
    totalPaginas = corpo.data.totalPages
  }
  return opcoes
}

async function listarSetores(requisitar: Requisicao, signal: AbortSignal) {
  const opcoes: OpcaoFiltro[] = []
  let totalPaginas = 1
  for (let pagina = 1; pagina <= totalPaginas; pagina++) {
    const resposta = await requisitar(
      `/api/setores?pagina=${pagina}&limite=${LIMITE}`,
      { signal },
    )
    if (!resposta.ok) throw new Error(await mensagemErro(resposta))
    const corpo = (await resposta.json()) as {
      setores: { id: number; nome: string }[]
      paginacao: { totalPaginas: number }
    }
    for (const setor of corpo.setores)
      opcoes.push({ value: String(setor.id), label: setor.nome })
    totalPaginas = corpo.paginacao.totalPaginas
  }
  return opcoes
}
