"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { CampoTextarea, CampoTexto } from "@/components/formulario/campos"
import { FormularioDialogo } from "@/components/formulario/formulario-dialogo"
import type { Cargo, DadosCargo } from "../api"

const schema = z.object({
  nome: z
    .string()
    .trim()
    .min(2, "Informe pelo menos 2 caracteres.")
    .max(100, "Use até 100 caracteres."),
  descricao: z
    .string()
    .trim()
    .max(255, "Use até 255 caracteres.")
    .transform((valor) => valor || null),
})

export function FormularioCargo({
  cargo,
  empresa,
  aoSalvar,
  aoFechar,
}: {
  cargo?: Cargo
  empresa: string
  aoSalvar: (dados: DadosCargo) => Promise<void>
  aoFechar: () => void
}) {
  return (
    <FormularioDialogo
      titulo={cargo ? "Editar cargo" : "Novo cargo"}
      descricao={"Empresa: " + empresa}
      valoresIniciais={{
        nome: cargo?.nome ?? "",
        descricao: cargo?.descricao ?? "",
      }}
      resolver={zodResolver(schema)}
      aoEnviar={aoSalvar}
      aoFechar={aoFechar}
      rotuloSalvar={cargo ? "Salvar alterações" : "Cadastrar cargo"}
      mensagemSucesso={cargo ? "Cargo atualizado." : "Cargo cadastrado."}
    >
      {(form) => (
        <>
          <CampoTexto
            form={form}
            nome="nome"
            rotulo="Nome do cargo"
            aria-required
            maxLength={100}
            ajuda="O nome pode influenciar o perfil de acesso dos usuários vinculados."
          />
          <CampoTextarea
            form={form}
            nome="descricao"
            rotulo="Descrição (opcional)"
            maxLength={255}
            rows={3}
          />
        </>
      )}
    </FormularioDialogo>
  )
}
