import { z } from "zod"
import { cabeEmTextMysql } from "@/lib/limites-texto"
import { RECURSOS_PERMISSAO } from "@/lib/permissoes"
import { idSchema } from "../producao/producao.schema"
export { idSchema }
const campos = {
  nome: z.string().trim().min(1).max(100),
  descricao: z.string().trim().max(255).nullable().optional(),
  ativo: z.boolean().optional(),
}
export const TIPO_SETOR_PADRAO = "Outro"
export const setorSchema = z.strictObject({
  ...campos,
  tipo: z.string().trim().min(1).max(80).optional(),
})
export const editarSetorSchema = setorSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Informe dados para alteração.")
export const setoresSchema = z
  .array(idSchema)
  .min(1)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, "Não repita setores.")
export const fluxoSchema = z.strictObject({
  ...campos,
  setores: setoresSchema,
})
export const editarFluxoSchema = fluxoSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Informe dados para alteração.")
const inteiro = (padrao: string, max: number) =>
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .default(padrao)
    .transform(Number)
    .pipe(z.number().int().max(max))
export const listarSchema = z.strictObject({
  pagina: inteiro("1", 2147483647),
  limite: inteiro("20", 100),
  nome: z.string().trim().min(1).max(100).optional(),
  status: z.enum(["ATIVO", "INATIVO"]).optional(),
})
export const associarSchema = z.strictObject({ fluxoId: idSchema })
export const etapaSchema = z.strictObject({ etapaId: idSchema })
export type Cadastro = z.infer<typeof setorSchema>
export type Edicao = z.infer<typeof editarFluxoSchema> & { tipo?: string }
export type Listagem = z.infer<typeof listarSchema>
export const recursosSetorSchema = z.strictObject({
  // O conjunto anterior pode conter chaves legadas. Apenas "recursos" define o novo acesso.
  anteriores: z
    .array(z.string().refine((valor) => Array.from(valor).length <= 100))
    .refine((valores) => cabeEmTextMysql(JSON.stringify(valores)), {
      message: "A seleção anterior excede o limite da auditoria.",
    })
    .optional(),
  recursos: z
    .array(z.enum(RECURSOS_PERMISSAO))
    .max(RECURSOS_PERMISSAO.length)
    .refine(
      (itens) => new Set(itens).size === itens.length,
      "Não repita recursos.",
    ),
})
export const tipoSetorSchema = z.strictObject({
  nome: z.string().trim().min(1).max(80),
})
export const alterarTipoSetorSchema = z.strictObject({ ativo: z.boolean() })
export const listarTiposSchema = z.strictObject({
  status: z.enum(["ATIVO", "INATIVO"]).optional(),
})
