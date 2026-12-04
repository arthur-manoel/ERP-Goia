"use client"

import { useMemo, useRef, useState } from "react"
import {
  BriefcaseBusiness,
  CircleCheck,
  CircleMinus,
  Pencil,
  Plus,
} from "lucide-react"
import { toast } from "sonner"
import { ConfirmarAcao } from "@/components/dialogos/confirmar-acao"
import { PageHeader } from "@/components/layout/page-header"
import { BarraFiltros } from "@/components/listagem/barra-filtros"
import { Listagem, type ColunaListagem } from "@/components/listagem/listagem"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAutenticacao } from "@/features/autenticacao/provedor-autenticacao"
import { useListagem } from "@/hooks/use-listagem"
import { foiCancelada, mensagemDeErro } from "@/lib/listagem/contratos"
import {
  alterarStatusCargo,
  consultarCargo,
  criarFonteCargos,
  salvarCargo,
  type Cargo,
  type RevisaoCargo,
} from "../api"
import { FormularioCargo } from "./formulario-cargo"

const colunas: ColunaListagem<Cargo>[] = [
  {
    id: "nome",
    cabecalho: "Cargo",
    campoOrdenacao: "nome",
    className: "min-w-32 whitespace-normal",
    celula: (cargo) => (
      <>
        <span className="font-medium wrap-anywhere">{cargo.nome}</span>
        {cargo.descricao && (
          <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground md:hidden">
            {cargo.descricao}
          </p>
        )}
      </>
    ),
  },
  {
    id: "descricao",
    cabecalho: "Descrição",
    className: "hidden max-w-sm whitespace-normal md:table-cell",
    celula: (cargo) => (
      <span className="wrap-anywhere text-muted-foreground">
        {cargo.descricao || "—"}
      </span>
    ),
  },
  {
    id: "status",
    cabecalho: "Situação",
    campoOrdenacao: "status",
    celula: (cargo) => (
      <Badge variant={cargo.status === "ATIVO" ? "default" : "secondary"}>
        {cargo.status === "ATIVO" ? "Ativo" : "Inativo"}
      </Badge>
    ),
  },
  {
    id: "vinculos",
    cabecalho: "Vínculos",
    className: "hidden sm:table-cell",
    celula: (cargo) => cargo.quantidade_usuarios,
  },
]

type Dialogo =
  { tipo: "novo" } | { tipo: "editar" | "situacao"; revisao: RevisaoCargo }

export function TelaCargos() {
  const { empresa } = useAutenticacao()
  if (!empresa) return null
  return <CadastroCargos key={empresa.id} empresa={empresa} />
}

function CadastroCargos({
  empresa,
}: {
  empresa: { id: number; nome: string }
}) {
  const { requisitar, chaveEmpresa, conferirEmpresa } = useAutenticacao()
  const fonte = useMemo(
    () => criarFonteCargos(requisitar, empresa.id),
    [requisitar, empresa.id],
  )
  const listagem = useListagem({ fonte, limite: 10 })
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const [abrindo, setAbrindo] = useState(false)
  const [salvandoSituacao, setSalvandoSituacao] = useState(false)
  const consultando = useRef(false)
  const gravandoSituacao = useRef(false)
  const fechar = () => setDialogo(null)
  const ocupado = abrindo || listagem.atualizando

  async function abrir(tipo: "editar" | "situacao", cargo: Cargo) {
    if (consultando.current) return
    consultando.current = true
    setAbrindo(true)
    try {
      const revisao = await consultarCargo(requisitar, empresa.id, cargo.id)
      conferirEmpresa(chaveEmpresa)
      if (tipo === "situacao" && revisao.cargo.status !== cargo.status) {
        listagem.recarregar()
        throw new Error("A situação do cargo mudou. Confira a listagem.")
      }
      setDialogo({ tipo, revisao })
    } catch (erro) {
      if (!foiCancelada(erro))
        toast.error(mensagemDeErro(erro, "Não foi possível consultar o cargo."))
    } finally {
      consultando.current = false
      setAbrindo(false)
    }
  }

  const mudancaSituacao = dialogo?.tipo === "situacao" ? dialogo.revisao : null
  const inativar = mudancaSituacao?.cargo.status === "ATIVO"
  const rotuloSituacao = inativar ? "Inativar" : "Reativar"

  async function confirmarSituacao() {
    if (!mudancaSituacao || gravandoSituacao.current) return
    gravandoSituacao.current = true
    setSalvandoSituacao(true)
    try {
      await alterarStatusCargo(requisitar, empresa.id, mudancaSituacao)
      conferirEmpresa(chaveEmpresa)
      listagem.recarregar()
      fechar()
      toast.success(inativar ? "Cargo inativado." : "Cargo reativado.")
    } catch (erro) {
      if (!foiCancelada(erro))
        toast.error(mensagemDeErro(erro, "Não foi possível mudar a situação."))
    } finally {
      gravandoSituacao.current = false
      setSalvandoSituacao(false)
    }
  }

  const edicao = dialogo?.tipo === "editar" ? dialogo.revisao : undefined

  return (
    <>
      <PageHeader
        titulo="Cargos"
        descricao={"Gerencie os cargos de " + empresa.nome + "."}
        acoes={
          listagem.estado !== "erro" && (
            <Button
              disabled={abrindo}
              onClick={() => setDialogo({ tipo: "novo" })}
            >
              <Plus aria-hidden />
              Novo cargo
            </Button>
          )
        }
      />
      <p className="text-sm text-muted-foreground">
        Nomes como Produção, Vendas (ou Comercial) e Financeiro podem definir o
        perfil funcional. O acesso à Administração depende do nível de acesso do
        usuário ou do vínculo com a empresa.
      </p>
      <BarraFiltros
        listagem={listagem}
        rotuloBusca="Buscar cargos"
        placeholderBusca="Buscar cargos"
        campos={[
          {
            tipo: "selecao",
            chave: "status",
            rotulo: "Situação",
            opcaoTodos: "Todas as situações",
            opcoes: [
              { valor: "ATIVO", rotulo: "Ativos" },
              { valor: "INATIVO", rotulo: "Inativos" },
            ],
          },
        ]}
      />
      {abrindo && (
        <p role="status" className="sr-only">
          Consultando cargo…
        </p>
      )}
      <Listagem
        listagem={listagem}
        colunas={colunas}
        chaveItem={(cargo) => cargo.id}
        rotulo="Cargos"
        rotuloAcoesDe={(cargo) => "Ações de " + cargo.nome}
        substantivo={{ singular: "cargo", plural: "cargos" }}
        vazio={{
          icone: <BriefcaseBusiness aria-hidden />,
          titulo: "Nenhum cargo cadastrado",
          descricao: "Cadastre um cargo para a empresa selecionada.",
        }}
        acoes={[
          {
            rotulo: "Editar",
            icone: <Pencil aria-hidden />,
            desabilitada: () => ocupado,
            aoSelecionar: (cargo) => void abrir("editar", cargo),
          },
          {
            rotulo: "Reativar",
            icone: <CircleCheck aria-hidden />,
            oculta: (cargo) => cargo.status !== "INATIVO",
            desabilitada: () => ocupado,
            aoSelecionar: (cargo) => void abrir("situacao", cargo),
          },
          {
            rotulo: "Inativar",
            icone: <CircleMinus aria-hidden />,
            destrutiva: true,
            oculta: (cargo) => cargo.status !== "ATIVO",
            desabilitada: () => ocupado,
            aoSelecionar: (cargo) => void abrir("situacao", cargo),
          },
        ]}
      />
      {(dialogo?.tipo === "novo" || edicao) && (
        <FormularioCargo
          cargo={edicao?.cargo}
          empresa={empresa.nome}
          aoFechar={fechar}
          aoSalvar={async (dados) => {
            await salvarCargo(requisitar, empresa.id, dados, edicao)
            conferirEmpresa(chaveEmpresa)
            listagem.recarregar()
          }}
        />
      )}
      {mudancaSituacao && (
        <ConfirmarAcao
          aberto
          titulo={rotuloSituacao + " cargo?"}
          descricao={
            inativar
              ? "Transfira os vínculos ativos de “" +
                mudancaSituacao.cargo.nome +
                "” para outro cargo antes de inativá-lo."
              : "“" +
                mudancaSituacao.cargo.nome +
                "” voltará a ficar disponível para novos vínculos."
          }
          rotuloConfirmar={rotuloSituacao}
          rotuloOcupado={inativar ? "Inativando…" : "Reativando…"}
          destrutivo={inativar}
          ocupado={salvandoSituacao}
          onConfirmar={() => void confirmarSituacao()}
          onFechar={fechar}
        />
      )}
    </>
  )
}
