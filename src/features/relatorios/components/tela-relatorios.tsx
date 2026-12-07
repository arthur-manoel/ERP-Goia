"use client"

import Link from "next/link"
import { PageHeader } from "@/components/layout/page-header"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useAutenticacao } from "@/features/autenticacao/provedor-autenticacao"
import { SearchSelect } from "@/features/erp/components/seletor-pesquisavel"
import { relatorioComprasFornecedor } from "../compras-fornecedor"
import { relatorioConsumoOp } from "../consumo-op"
import { relatorioVendas } from "../definicoes"
import { relatorioEstoqueValorizado } from "../estoque-valorizado"
import { useOpcoesFiltros } from "../usar-opcoes-filtros"
import { PainelRelatorio } from "./painel-relatorio"

export function TelaRelatorios() {
  const { estado, empresas, empresa, selecionarEmpresa } = useAutenticacao()
  const opcoes = useOpcoesFiltros()

  const cabecalho = (
    <PageHeader
      titulo="Relatórios"
      descricao="Consulte os dados da empresa com filtros e exporte em CSV ou PDF."
    />
  )

  if (estado === "carregando")
    return (
      <>
        {cabecalho}
        <Skeleton
          role="status"
          aria-label="Carregando relatórios"
          className="h-80 w-full"
        />
      </>
    )

  if (estado === "anonimo")
    return (
      <>
        {cabecalho}
        <Alert>
          <AlertDescription>
            Entre na sua conta para consultar os relatórios.{" "}
            <Link href="/login" className="underline">
              Ir para o login
            </Link>
          </AlertDescription>
        </Alert>
      </>
    )

  const seletorEmpresa =
    empresas.length > 1 ? (
      <SearchSelect
        value={empresa ? String(empresa.id) : ""}
        onValueChange={(valor) => selecionarEmpresa(Number(valor))}
        label="Empresa ativa"
        className="w-full sm:w-80"
        options={empresas.map((item) => ({
          value: String(item.id),
          label: item.nome,
        }))}
      />
    ) : null

  if (!empresa)
    return (
      <>
        {cabecalho}
        <Alert>
          <AlertDescription>
            Selecione uma empresa para consultar os relatórios.
          </AlertDescription>
        </Alert>
        {seletorEmpresa}
      </>
    )

  return (
    <>
      {cabecalho}
      {seletorEmpresa}
      {opcoes.erro && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{opcoes.erro}</AlertDescription>
        </Alert>
      )}
      <Tabs defaultValue={relatorioEstoqueValorizado.id}>
        <TabsList className="grid w-full grid-cols-2 gap-1 group-data-horizontal/tabs:h-auto sm:flex sm:w-fit [&_[data-slot=tabs-trigger]]:h-auto [&_[data-slot=tabs-trigger]]:min-h-8">
          <TabsTrigger value={relatorioEstoqueValorizado.id}>
            Estoque
          </TabsTrigger>
          <TabsTrigger value={relatorioConsumoOp.id}>
            Consumo por OP
          </TabsTrigger>
          <TabsTrigger value={relatorioComprasFornecedor.id}>
            Compras por fornecedor
          </TabsTrigger>
          <TabsTrigger value={relatorioVendas.id}>Vendas</TabsTrigger>
        </TabsList>
        {/* A chave com a empresa descarta resultados e filtros ao trocar de empresa. */}
        <TabsContent value={relatorioEstoqueValorizado.id} className="pt-4">
          <PainelRelatorio
            key={`${empresa.id}:${relatorioEstoqueValorizado.id}`}
            definicao={relatorioEstoqueValorizado}
            produtos={opcoes.produtos}
            setores={opcoes.setores}
            nomeEmpresa={empresa.nome}
          />
        </TabsContent>
        <TabsContent value={relatorioConsumoOp.id} className="pt-4">
          <PainelRelatorio
            key={`${empresa.id}:${relatorioConsumoOp.id}`}
            definicao={relatorioConsumoOp}
            produtos={opcoes.produtos}
            setores={opcoes.setores}
            nomeEmpresa={empresa.nome}
          />
        </TabsContent>
        <TabsContent value={relatorioComprasFornecedor.id} className="pt-4">
          <PainelRelatorio
            key={`${empresa.id}:${relatorioComprasFornecedor.id}`}
            definicao={relatorioComprasFornecedor}
            produtos={opcoes.produtos}
            setores={opcoes.setores}
            nomeEmpresa={empresa.nome}
          />
        </TabsContent>
        <TabsContent value={relatorioVendas.id} className="pt-4">
          <PainelRelatorio
            key={`${empresa.id}:${relatorioVendas.id}`}
            definicao={relatorioVendas}
            produtos={opcoes.produtos}
            setores={opcoes.setores}
            nomeEmpresa={empresa.nome}
          />
        </TabsContent>
      </Tabs>
    </>
  )
}
