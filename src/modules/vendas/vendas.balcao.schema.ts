import { z } from "zod"
import {
  dataRecebimento,
  idRecebimento,
  recebimentoSchema,
} from "@/modules/recebimentos/recebimentos.schema"
import { MAX_PARCELAS } from "@/modules/pedido-recebiveis/recebiveis.schema"

export const confirmarBalcaoSchema = z.strictObject({
  versao: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
  idLocal: idRecebimento,
  idCategoria: idRecebimento,
  pagamentos: z.array(recebimentoSchema.omit({ data: true })).max(12),
  prazo: z
    .strictObject({
      idCondicao: idRecebimento,
      vencimentos: z.array(dataRecebimento).min(1).max(MAX_PARCELAS),
    })
    .optional(),
})

export type ConfirmarBalcao = z.infer<typeof confirmarBalcaoSchema>
