import { z } from "zod"
import { loginSchema as contrato } from "@/modules/auth/auth.schema"

export const loginSchema = z.object({
  usuario: z
    .string()
    .refine((valor) => contrato.shape.email.safeParse(valor).success, {
      message: "Informe um e-mail válido.",
    })
    .trim(),
  senha: z.string().min(1, "Informe a senha.").max(1024, "Senha muito longa."),
})

export type DadosLogin = z.infer<typeof loginSchema>
