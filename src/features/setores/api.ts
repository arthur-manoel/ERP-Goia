import { z } from "zod"
import type {
  AlteracoesSetor,
  SetorApi,
  TipoSetor,
  ValoresSetor,
} from "./tipos"

export type Requisitar = (url: string, init?: RequestInit) => Promise<Response>

const idSchema = z.number().int().positive()
export const setorSchemaApi = z.object({
  id: idSchema,
  nome: z.string(),
  tipo: z.string(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  recursos: z.array(z.string()),
})
const permissoesSchema = z.object({
  ler: z.boolean(),
  criar: z.boolean(),
  editar: z.boolean(),
  excluir: z.boolean(),
})
export const metaSetoresSchema = z.object({
  permissoes: permissoesSchema,
  administrador: z.boolean(),
})
const tipoSchemaApi = z.object({
  id: idSchema,
  nome: z.string(),
  ativo: z.boolean(),
})

/** Toda chamada leva o X-Empresa-Id da empresa da tela; `requisitar` recusa se a ativa mudou. */
export function cabecalhosEmpresa(idEmpresa: number, json = false) {
  idSchema.max(2_147_483_647).parse(idEmpresa)
  return {
    "X-Empresa-Id": String(idEmpresa),
    ...(json ? { "Content-Type": "application/json" } : {}),
  }
}

function validar<T>(schema: z.ZodType<T>, dados: unknown): T {
  const resultado = schema.safeParse(dados)
  if (!resultado.success) throw new Error("Resposta de setores inválida.")
  return resultado.data
}

async function lerResposta(resposta: Response): Promise<unknown> {
  const corpo: unknown = await resposta.json().catch(() => null)
  if (!resposta.ok) {
    const mensagem =
      typeof corpo === "object" && corpo && "error" in corpo
        ? (corpo as { error: unknown }).error
        : undefined
    throw new Error(
      typeof mensagem === "string"
        ? mensagem
        : resposta.status === 403
          ? "Você não tem permissão para esta operação."
          : `Falha na requisição (${resposta.status}).`,
    )
  }
  return corpo
}

async function setorDaResposta(resposta: Response, idEsperado?: number) {
  const { setor } = validar(
    z.object({ setor: setorSchemaApi }),
    await lerResposta(resposta),
  )
  if (idEsperado !== undefined && setor.id !== idEsperado)
    throw new Error("Resposta de setores inválida.")
  return setor
}

export async function listarTipos(
  requisitar: Requisitar,
  idEmpresa: number,
  filtro?: { status?: "ATIVO" | "INATIVO"; sinal?: AbortSignal },
) {
  const query = filtro?.status ? `?status=${filtro.status}` : ""
  const dados = validar(
    z.object({ tipos: z.array(tipoSchemaApi) }),
    await lerResposta(
      await requisitar(`/api/tipos-setor${query}`, {
        signal: filtro?.sinal,
        headers: cabecalhosEmpresa(idEmpresa),
      }),
    ),
  )
  return dados.tipos satisfies TipoSetor[]
}

export async function criarSetor(
  requisitar: Requisitar,
  idEmpresa: number,
  valores: ValoresSetor,
) {
  const descricao = valores.descricao.trim()
  return setorDaResposta(
    await requisitar("/api/setores", {
      method: "POST",
      headers: cabecalhosEmpresa(idEmpresa, true),
      body: JSON.stringify({
        nome: valores.nome.trim(),
        tipo: valores.tipo,
        ...(descricao ? { descricao } : {}),
      }),
    }),
  )
}

export async function editarSetor(
  requisitar: Requisitar,
  idEmpresa: number,
  setor: SetorApi,
  alteracoes: AlteracoesSetor,
) {
  if (!Object.keys(alteracoes).length)
    throw new Error("Nenhuma alteração para salvar.")
  return setorDaResposta(
    await requisitar(`/api/setores/${setor.id}`, {
      method: "PATCH",
      headers: cabecalhosEmpresa(idEmpresa, true),
      body: JSON.stringify(alteracoes),
    }),
    setor.id,
  )
}

/** Inativar/reativar: único caminho que envia `ativo`. */
export async function alterarStatusSetor(
  requisitar: Requisitar,
  idEmpresa: number,
  setor: SetorApi,
  ativo: boolean,
) {
  return setorDaResposta(
    await requisitar(`/api/setores/${setor.id}`, {
      method: "PATCH",
      headers: cabecalhosEmpresa(idEmpresa, true),
      body: JSON.stringify({ ativo }),
    }),
    setor.id,
  )
}

export class PermissoesDesatualizadas extends Error {}

class ConfirmacaoIndisponivel extends Error {}

const avisoPendente =
  "O envio ainda pode ser concluído. Fechar não cancela a gravação. Reabra o setor para conferir."

// Inclui a espera pela renovação da sessão e pela leitura do corpo da resposta.
// Abortar só o fetch não interrompe uma renovação compartilhada entre abas.
async function comPrazo<T>(operacao: (sinal: AbortSignal) => Promise<T>) {
  const controle = new AbortController()
  let temporizador: ReturnType<typeof setTimeout> | undefined
  const limite = new Promise<never>((_, rejeitar) => {
    temporizador = setTimeout(() => {
      rejeitar(new ConfirmacaoIndisponivel())
      controle.abort()
    }, 15_000)
  })
  try {
    return await Promise.race([operacao(controle.signal), limite])
  } finally {
    clearTimeout(temporizador)
  }
}

export async function consultarPermissoesSetor(
  requisitar: Requisitar,
  idEmpresa: number,
  id: number,
) {
  return comPrazo(async (signal) =>
    setorDaResposta(
      await requisitar(`/api/setores/${id}/recursos`, {
        headers: cabecalhosEmpresa(idEmpresa),
        signal,
      }),
      id,
    ),
  )
}

export async function substituirRecursos(
  requisitar: Requisitar,
  idEmpresa: number,
  setor: SetorApi,
  recursos: string[],
) {
  async function enviar(signal: AbortSignal) {
    const resposta = await requisitar(`/api/setores/${setor.id}/recursos`, {
      method: "PUT",
      signal,
      headers: cabecalhosEmpresa(idEmpresa, true),
      body: JSON.stringify({ recursos, anteriores: setor.recursos }),
    })
    if (resposta.status === 409)
      throw new PermissoesDesatualizadas(
        "Reabra o setor e confira a seleção atual antes de salvar.",
      )
    // Um intermediário pode falhar depois de o servidor gravar a alteração.
    if (resposta.status === 408 || resposta.status >= 500)
      throw new ConfirmacaoIndisponivel()
    if (!resposta.ok) return setorDaResposta(resposta, setor.id)
    const dados: unknown = await resposta.json()
    const resultado = z.object({ setor: setorSchemaApi }).safeParse(dados)
    if (
      resultado.success &&
      resultado.data.setor.id === setor.id &&
      atuaisIguais(resultado.data.setor.recursos, recursos)
    )
      return resultado.data.setor
    throw new PermissoesDesatualizadas(
      "A resposta diverge do envio. Reabra o setor para conferir.",
    )
  }

  try {
    return await comPrazo(enviar)
  } catch (causa) {
    if (!(
      causa instanceof TypeError ||
      causa instanceof SyntaxError ||
      causa instanceof ConfirmacaoIndisponivel
    ))
      throw causa
    // Uma falha de rede pode ocorrer depois da confirmação no banco.
    // Consulte a mesma empresa uma vez, sem repetir a escrita.
    let atual: SetorApi
    try {
      atual = await consultarPermissoesSetor(requisitar, idEmpresa, setor.id)
    } catch (falha) {
      throw new PermissoesDesatualizadas(avisoPendente, { cause: falha })
    }
    if (atuaisIguais(atual.recursos, recursos)) return atual
    if (!atuaisIguais(atual.recursos, setor.recursos))
      throw new PermissoesDesatualizadas(
        "As permissões mudaram. Reabra o setor antes de editar novamente.",
      )
    throw new PermissoesDesatualizadas(avisoPendente)
  }
}

function atuaisIguais(atuais: string[], esperados: string[]) {
  return (
    atuais.length === esperados.length &&
    atuais.every((r) => esperados.includes(r))
  )
}

export async function criarTipo(
  requisitar: Requisitar,
  idEmpresa: number,
  nome: string,
) {
  const { tipo } = validar(
    z.object({ tipo: tipoSchemaApi }),
    await lerResposta(
      await requisitar("/api/tipos-setor", {
        method: "POST",
        headers: cabecalhosEmpresa(idEmpresa, true),
        body: JSON.stringify({ nome: nome.trim() }),
      }),
    ),
  )
  return tipo
}

export async function alterarStatusTipo(
  requisitar: Requisitar,
  idEmpresa: number,
  tipo: TipoSetor,
  ativo: boolean,
) {
  const { tipo: salvo } = validar(
    z.object({ tipo: tipoSchemaApi }),
    await lerResposta(
      await requisitar(`/api/tipos-setor/${tipo.id}`, {
        method: "PATCH",
        headers: cabecalhosEmpresa(idEmpresa, true),
        body: JSON.stringify({ ativo }),
      }),
    ),
  )
  return salvo
}
