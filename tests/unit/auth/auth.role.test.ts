import { describe, expect, it } from "vitest"
import { perfisDosRecursos, resolveUserRole } from "@/modules/auth/auth.role"

type Vinculo = Parameters<typeof resolveUserRole>[0]["usuario_empresa"][number]
const vinculo = (parcial: Partial<Vinculo> = {}): Vinculo => ({
  id_empresa: 1,
  status: "ATIVO",
  nivel_acesso: "USUARIO",
  empresas: { status: "ATIVA" },
  cargos: { id_empresa: 1, nome: "Operador", status: "ATIVO" },
  setores: null,
  ...parcial,
})
const usuario = (v: Vinculo, nivel = "USUARIO") => ({
  nivel_acesso: nivel,
  usuario_empresa: [v],
})

describe("resolveUserRole (5.1: nome de setor não concede privilégio)", () => {
  it("renomear o setor de Produção para Administrativo não vira ADMINISTRACAO", () => {
    const setor = (nome: string) => ({
      id_empresa: 1,
      status: "ATIVO",
      nome, // campo extra ignorado: o nome não é lido
      permissoes_setor: [{ recurso: "ORDENS_PRODUCAO" }],
    })
    const antes = resolveUserRole(
      usuario(vinculo({ setores: setor("Produção") })),
    )
    const depois = resolveUserRole(
      usuario(vinculo({ setores: setor("Administrativo") })),
    )
    expect(antes).toBe("PRODUCAO")
    expect(depois).toBe("PRODUCAO")
  })
  it("setor sem permissoes_setor não gera perfil, mesmo chamado Administração", () => {
    const setores = {
      id_empresa: 1,
      status: "ATIVO",
      nome: "Administração",
      tipo: "Administração",
      permissoes_setor: [],
    }
    expect(resolveUserRole(usuario(vinculo({ setores })))).toBeNull()
  })
  it("nome de cargo Administrativo não concede ADMINISTRACAO", () => {
    expect(
      resolveUserRole(
        usuario(
          vinculo({
            cargos: { id_empresa: 1, nome: "Administrativo", status: "ATIVO" },
          }),
        ),
      ),
    ).toBeNull()
  })
  it("ADMINISTRACAO vem só de flags estáveis", () => {
    expect(resolveUserRole(usuario(vinculo(), "ADMIN"))).toBe("ADMINISTRACAO")
    expect(resolveUserRole(usuario(vinculo({ nivel_acesso: "EMPRESA" })))).toBe(
      "ADMINISTRACAO",
    )
  })
  it("vínculo EMPRESA ativo mantém acesso com cargo e setor de Produção", () => {
    expect(
      resolveUserRole(
        usuario(
          vinculo({
            nivel_acesso: "EMPRESA",
            cargos: { id_empresa: 1, nome: "Produção", status: "ATIVO" },
            setores: {
              id_empresa: 1,
              status: "ATIVO",
              permissoes_setor: [{ recurso: "ORDENS_PRODUCAO" }],
            },
          }),
        ),
      ),
    ).toBe("ADMINISTRACAO")
  })
  it("setor inativo ou vínculo inativo não concedem perfil", () => {
    const setores = {
      id_empresa: 1,
      status: "INATIVO",
      permissoes_setor: [{ recurso: "PEDIDOS" }],
    }
    expect(resolveUserRole(usuario(vinculo({ setores })))).toBeNull()
    expect(
      resolveUserRole(
        usuario(vinculo({ status: "INATIVO", nivel_acesso: "EMPRESA" })),
      ),
    ).toBeNull()
  })
  it("perfis conflitantes continuam ambíguos (sem perfil arbitrário)", () => {
    const setores = {
      id_empresa: 1,
      status: "ATIVO",
      permissoes_setor: [{ recurso: "PEDIDOS" }],
    }
    expect(
      resolveUserRole(
        usuario(
          vinculo({
            setores,
            cargos: { id_empresa: 1, nome: "Produção", status: "ATIVO" },
          }),
        ),
      ),
    ).toBeNull()
  })
  it("preserva somente as fontes de perfil da empresa do vínculo", () => {
    const cargos = { id_empresa: 1, nome: "Produção", status: "ATIVO" }
    const setores = {
      id_empresa: 2,
      status: "ATIVO",
      permissoes_setor: [{ recurso: "PEDIDOS" }],
    }
    const perfil = (id_empresa: number) =>
      resolveUserRole(usuario(vinculo({ id_empresa, cargos, setores })))
    expect(perfil(1)).toBe("PRODUCAO")
    expect(perfil(2)).toBe("VENDAS")
    expect(perfil(3)).toBeNull()
  })
  it("cargo funcional continua funcionando", () => {
    expect(
      resolveUserRole(
        usuario(
          vinculo({
            cargos: { id_empresa: 1, nome: "Produção", status: "ATIVO" },
          }),
        ),
      ),
    ).toBe("PRODUCAO")
  })
})

describe("perfisDosRecursos", () => {
  it("nenhum recurso concede ADMINISTRACAO e desconhecidos são ignorados", () => {
    const todos = [
      "PRODUTOS",
      "SETORES",
      "FINANCEIRO",
      "ORDENS_PRODUCAO",
      "x",
      "constructor",
    ]
    expect([...perfisDosRecursos(todos)].sort()).toEqual([
      "FINANCEIRO",
      "PRODUCAO",
    ])
  })
})
