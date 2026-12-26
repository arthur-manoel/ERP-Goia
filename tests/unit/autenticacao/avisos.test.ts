import { describe, expect, it } from "vitest"
import { loginSchema } from "@/features/autenticacao/schemas"
import { loginSchema as contrato } from "@/modules/auth/auth.schema"

describe("identificação por e-mail no login", () => {
  it.each([
    "",
    "  ",
    "operador",
    "nome@dominio",
    "a b@exemplo.test",
    "x".repeat(255),
  ])("recusa a entrada inválida antes do envio (%#)", (usuario) => {
    const leitura = loginSchema.safeParse({ usuario, senha: "teste" })
    expect(leitura.success).toBe(false)
    expect(leitura.error?.issues[0]?.message).toBe("Informe um e-mail válido.")
  })

  it("preserva o formato aceito pelo servidor e os espaços da senha", () => {
    const usuario = "  operador+setor@exemplo.test  "
    const senha = "  teste  "
    const dados = loginSchema.parse({ usuario, senha })
    expect({ email: dados.usuario, password: dados.senha }).toEqual(
      contrato.parse({ email: usuario, password: senha }),
    )
  })
})
