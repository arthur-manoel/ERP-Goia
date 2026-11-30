import { z } from "zod"
import { montarQuery } from "@/lib/listagem/parametros"
import type { FonteListagem } from "@/lib/listagem/tipos"

type Requisitar = (url: string, init?: RequestInit) => Promise<Response>

const rotaCargos = "/api/cargos"
const cargoSchema = z.object({
  id: z.number().int().positive(),
  id_empresa: z.number().int().positive(),
  nome: z.string(),
  descricao: z.string().nullable(),
  status: z.enum(["ATIVO", "INATIVO"]),
})
const cargoListadoSchema = cargoSchema.extend({
  quantidade_usuarios: z.number().int().nonnegative(),
})
const paginaSchema = z.object({
  data: z.array(cargoListadoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
})

export type Cargo = z.infer<typeof cargoListadoSchema>
export type RevisaoCargo = { cargo: Cargo; etag: string }
export type DadosCargo = { nome: string; descricao: string | null }

function validarResposta<T>(schema: z.ZodType<T>, dados: unknown): T {
  const resultado = schema.safeParse(dados)
  if (!resultado.success) throw new Error("Resposta de cargos inválida.")
  return resultado.data
}

async function lerResposta(resposta: Response): Promise<unknown> {
  const corpo = await resposta.json().catch(() => null)
  if (!resposta.ok) {
    throw new Error(
      typeof corpo?.error === "string"
        ? corpo.error
        : "Falha na requisição de cargos (" + resposta.status + ").",
    )
  }
  if (corpo?.success !== true) throw new Error("Resposta de cargos inválida.")
  return corpo.data
}

function conferirCargo(
  cargo: z.infer<typeof cargoSchema>,
  idEmpresa: number,
  id?: number,
) {
  if (cargo.id_empresa !== idEmpresa || (id !== undefined && cargo.id !== id))
    throw new Error("Resposta de cargos fora do contexto selecionado.")
}

export function criarFonteCargos(
  requisitar: Requisitar,
  idEmpresa: number,
): FonteListagem<Cargo> {
  return {
    async buscar(parametros, signal) {
      const query = montarQuery(parametros, {
        pagina: "page",
        limite: "limit",
        busca: "search",
        ordenarPor: "sortBy",
        direcao: "sortOrder",
      })
      const resposta = await requisitar(rotaCargos + "?" + query, {
        signal,
        headers: { "X-Empresa-Id": String(idEmpresa) },
      })
      const pagina = validarResposta(paginaSchema, await lerResposta(resposta))
      for (const cargo of pagina.data) conferirCargo(cargo, idEmpresa)
      if (
        pagina.page !== parametros.pagina ||
        pagina.limit !== parametros.limite
      )
        throw new Error("Resposta de paginação de cargos inválida.")
      return {
        itens: pagina.data,
        pagina: pagina.page,
        limite: pagina.limit,
        total: pagina.total,
        totalPaginas: Math.max(1, pagina.totalPages),
        meta: undefined,
      }
    },
  }
}

export async function consultarCargo(
  requisitar: Requisitar,
  idEmpresa: number,
  id: number,
): Promise<RevisaoCargo> {
  const resposta = await requisitar(rotaCargos + "/" + id, {
    headers: { "X-Empresa-Id": String(idEmpresa) },
  })
  const cargo = validarResposta(cargoListadoSchema, await lerResposta(resposta))
  conferirCargo(cargo, idEmpresa, id)
  const etag = resposta.headers.get("ETag")
  if (!etag) throw new Error("Não foi possível identificar a versão do cargo.")
  return { cargo, etag }
}

export async function salvarCargo(
  requisitar: Requisitar,
  idEmpresa: number,
  dados: DadosCargo,
  revisao?: RevisaoCargo,
) {
  const headers = {
    "X-Empresa-Id": String(idEmpresa),
    "Content-Type": "application/json",
  }
  if (!revisao) {
    const resposta = await requisitar(rotaCargos, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...dados, id_empresa: idEmpresa }),
    })
    conferirCargo(
      validarResposta(cargoSchema, await lerResposta(resposta)),
      idEmpresa,
    )
    return
  }

  const { cargo, etag } = revisao
  conferirCargo(cargo, idEmpresa)
  const alteracoes: Partial<DadosCargo> = {}
  if (dados.nome !== cargo.nome.trim()) alteracoes.nome = dados.nome
  if (dados.descricao !== (cargo.descricao?.trim() || null))
    alteracoes.descricao = dados.descricao
  if (Object.keys(alteracoes).length === 0) return

  const resposta = await requisitar(rotaCargos + "/" + cargo.id, {
    method: "PATCH",
    headers: { ...headers, "If-Match": etag },
    body: JSON.stringify(alteracoes),
  })
  conferirCargo(
    validarResposta(cargoSchema, await lerResposta(resposta)),
    idEmpresa,
    cargo.id,
  )
}

export async function alterarStatusCargo(
  requisitar: Requisitar,
  idEmpresa: number,
  { cargo, etag }: RevisaoCargo,
) {
  conferirCargo(cargo, idEmpresa)
  const inativar = cargo.status === "ATIVO"
  const rota = rotaCargos + "/" + cargo.id
  const resposta = await requisitar(inativar ? rota : rota + "/ativar", {
    method: inativar ? "DELETE" : "POST",
    headers: { "X-Empresa-Id": String(idEmpresa), "If-Match": etag },
  })
  const atualizado = validarResposta(cargoSchema, await lerResposta(resposta))
  conferirCargo(atualizado, idEmpresa, cargo.id)
  if (atualizado.status !== (inativar ? "INATIVO" : "ATIVO"))
    throw new Error("A API retornou uma situação diferente da solicitada.")
}
