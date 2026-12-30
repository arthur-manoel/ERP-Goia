import "server-only"
import type { Prisma } from "@/generated/prisma/client"
import type { Role } from "@/lib/auth-db"
import { HttpError } from "@/lib/api/errors"
import { administrador, type Contexto } from "../usuarios/usuarios.repository"
import { toSessionUser, userInclude } from "./auth.prisma-adapter"
import { lockUsers, revokeUserSessions } from "./auth.repository"
import { verifyAccessToken } from "./auth.service"

type EdicaoSetor = "consulta" | "recursos" | "ativar" | "inativar" | "editar"

export async function prepararEdicaoSetor(
  tx: Prisma.TransactionClient,
  idSetor: number,
  ctx: Contexto,
  token: string | undefined,
  operacao: EdicaoSetor,
) {
  // Nome, descrição e tipo não interferem no perfil.
  const vinculos =
    operacao === "editar" || operacao === "consulta"
      ? []
      : await tx.usuario_empresa.findMany({
          where: {
            id_setor: idSetor,
            id_empresa: ctx.idEmpresa,
            status: "ATIVO",
            empresas: { status: "ATIVA" },
          },
          select: { id_usuario: true },
          distinct: ["id_usuario"],
        })
  const ids = vinculos.map((vinculo) => vinculo.id_usuario)
  await lockUsers(tx, [...new Set([...ids, ctx.idUsuario])])
  const sessao = token ? await verifyAccessToken(token, tx) : null
  if (!sessao || Number(sessao.id) !== ctx.idUsuario)
    throw new HttpError(401, "Não autenticado.")
  const admin = await autorizarEdicao(tx, ctx, operacao)
  return { admin, perfis: await perfisAtuais(tx, ids) }
}

async function perfisAtuais(tx: Prisma.TransactionClient, ids: number[]) {
  if (!ids.length) return new Map<number, Role | null>()
  const usuarios = await tx.usuarios.findMany({
    where: { id: { in: ids } },
    include: userInclude,
  })
  return new Map(
    usuarios.map((usuario) => [
      usuario.id,
      toSessionUser(usuario)?.role ?? null,
    ]),
  )
}

export async function revogarPerfisAlterados(
  tx: Prisma.TransactionClient,
  antes: Awaited<ReturnType<typeof prepararEdicaoSetor>>,
) {
  const ids = [...antes.perfis.keys()]
  const depois = await perfisAtuais(tx, ids)
  const alterados = ids.filter((id) => antes.perfis.get(id) !== depois.get(id))
  if (!alterados.length) return
  if (!antes.admin)
    throw new HttpError(
      403,
      "Somente administradores da empresa podem alterar perfis.",
    )
  await revokeUserSessions(tx, alterados)
}

async function autorizarEdicao(
  tx: Prisma.TransactionClient,
  ctx: Contexto,
  operacao: EdicaoSetor,
) {
  await tx.$queryRaw`SELECT id FROM usuario_empresa
    WHERE id_usuario = ${ctx.idUsuario} AND id_empresa = ${ctx.idEmpresa} FOR UPDATE`
  const vinculo = await tx.usuario_empresa.findFirst({
    where: {
      id_usuario: ctx.idUsuario,
      id_empresa: ctx.idEmpresa,
      status: "ATIVO",
      empresas: { status: "ATIVA" },
      usuarios: { status: "ATIVO" },
    },
    select: {
      id: true,
      nivel_acesso: true,
      usuarios: { select: { nivel_acesso: true } },
    },
  })
  if (!vinculo) throw new HttpError(403, "Acesso negado à empresa.")
  if (administrador(vinculo)) return true
  if (operacao === "recursos" || operacao === "consulta")
    throw new HttpError(
      403,
      "Somente administradores da empresa podem alterar perfis.",
    )
  const permissoes = await tx.$queryRaw<
    { id: number }[]
  >`SELECT id FROM permissoes_usuario
      WHERE id_usuario_empresa = ${vinculo.id} AND recurso = 'SETORES'
        AND pode_editar = 1 AND (${operacao} <> 'inativar' OR pode_excluir = 1)
      FOR UPDATE`
  if (!permissoes.length) throw new HttpError(403, "Acesso negado.")
  return false
}
