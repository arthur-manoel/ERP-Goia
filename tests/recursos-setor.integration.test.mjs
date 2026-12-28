import { test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import {
  bancoLocal,
  typescript,
  httpProducao,
} from "./helpers/integracao-pedidos.mjs"
import {
  criarCenarioEmpresas,
  removerCenarioEmpresas,
} from "./helpers/auth-empresas.mjs"

test("Recursos do setor e sessões de funcionários por empresa", async (t) => {
  const url = bancoLocal(process.env.AUTH_TEST_DATABASE_URL)
  process.env.DATABASE_URL = url.href
  process.env.ACCESS_TOKEN_SECRET = randomUUID() + randomUUID()
  const hooks = typescript()
  const { prisma } = await import("../src/lib/prisma.ts")
  const { consultarRecursosSetor, salvar, substituirRecursosSetor } =
    await import("../src/modules/fluxos/fluxos.service.ts")
  let cenario, server
  try {
    cenario = await criarCenarioEmpresas(prisma)
    const { usuarios, empresas } = cenario
    const empresa = empresas[0].id
    const outra = empresas[1].id
    const setor = await prisma.setores.create({
      data: {
        id_empresa: empresa,
        nome: "Atendimento",
        permissoes_setor: { create: { recurso: "CLIENTES" } },
      },
    })
    const externo = await prisma.setores.create({
      data: { id_empresa: outra, nome: "Atendimento" },
    })
    const cargo = await prisma.cargos.create({
      data: { nome: "Operador", id_empresa: empresa },
    })
    await prisma.usuario_empresa.updateMany({
      where: { id_empresa: empresa, id_usuario: usuarios.vendas.id },
      data: { id_setor: setor.id, id_cargo: cargo.id },
    })
    const gestor = usuarios.semPermissoes
    await prisma.usuario_empresa.updateMany({
      where: { id_empresa: empresa, id_usuario: gestor.id },
      data: { nivel_acesso: "EMPRESA" },
    })
    const http = await httpProducao()
    server = http.server
    async function login({ email, password }) {
      const r = await fetch(http.base + "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      assert.equal(r.status, 200)
      const cookie = r.headers.get("set-cookie")?.split(";")[0]
      assert.ok(cookie)
      const { accessToken, role } = await r.json()
      return {
        cookie,
        role,
        headers: { Authorization: "Bearer " + accessToken },
      }
    }
    const admin = await login(gestor)
    const pessoa = await login(usuarios.vendas)
    const independente = await login(usuarios.financeiro)
    const acesso = async (sessao) =>
      (
        await fetch(http.base + "/api/auth/empresas", {
          headers: sessao.headers,
        })
      ).status
    const put = (recursos, id = setor.id, idEmpresa = empresa, anteriores) =>
      fetch(http.base + "/api/setores/" + id + "/recursos", {
        method: "PUT",
        headers: {
          ...admin.headers,
          "Content-Type": "application/json",
          "X-Empresa-Id": String(idEmpresa),
        },
        body: JSON.stringify({ recursos, anteriores }),
      })
    const consultar = (id = setor.id, sessao = admin) =>
      fetch(http.base + "/api/setores/" + id + "/recursos", {
        headers: { ...sessao.headers, "X-Empresa-Id": String(empresa) },
      })
    const eventos = () =>
      prisma.auditoria.findMany({
        where: {
          id_empresa: empresa,
          tabela: "permissoes_setor",
          id_registro: setor.id,
        },
        orderBy: { id: "asc" },
      })
    await t.test(
      "erros de entrada e de empresa não alteram recursos nem sessões",
      async () => {
        assert.equal((await put(["CLIENTES", "CLIENTES"])).status, 400)
        assert.equal((await put(["CLIENTES", "FINANCEIRO"])).status, 422)
        assert.equal((await put([], externo.id)).status, 404)
        assert.equal((await put([], externo.id, outra)).status, 403)
        assert.equal(
          (await put(["FINANCEIRO"], setor.id, empresa, ["ESTOQUE"])).status,
          409,
        )
        assert.equal(await acesso(pessoa), 200)
        assert.equal((await eventos()).length, 0)
      },
    )
    await t.test(
      "a conferência aguarda a empresa antes de liberar o editor",
      async () => {
        assert.equal((await consultar(externo.id)).status, 404)
        assert.equal((await consultar(setor.id, pessoa)).status, 403)
        const leitura = await consultar()
        assert.equal(leitura.status, 200)
        assert.equal(leitura.headers.get("cache-control"), "no-store")
        assert.deepEqual((await leitura.json()).setor.recursos, ["CLIENTES"])
        let conferencia
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM empresas WHERE id = ${empresa} FOR UPDATE`
          conferencia = consultar()
          const resultado = await Promise.race([
            conferencia,
            new Promise((resolve) =>
              setTimeout(() => resolve("pendente"), 500),
            ),
          ])
          assert.equal(resultado, "pendente")
        })
        assert.equal((await conferencia).status, 200)
        assert.equal((await eventos()).length, 0)
      },
    )
    await t.test(
      "a comparação aceita chaves antigas sem concedê-las novamente",
      async () => {
        const legados = [
          "",
          ...Array.from({ length: 101 }, (_, i) => "ANTIGO_" + i),
        ]
        const antigo = await prisma.setores.create({
          data: {
            id_empresa: empresa,
            nome: "Legado",
            permissoes_setor: {
              create: legados.map((recurso) => ({ recurso })),
            },
          },
        })
        const anterior = (await (await consultar(antigo.id)).json()).setor
          .recursos
        assert.equal(anterior.length, legados.length)
        assert.equal(
          (await put(["ANTIGO_0"], antigo.id, empresa, anterior)).status,
          400,
        )
        assert.equal(
          (await put([], antigo.id, empresa, anterior.slice(1))).status,
          409,
        )
        assert.equal(
          (await put(["ESTOQUE"], antigo.id, empresa, anterior)).status,
          200,
        )
        const auditoria = await prisma.auditoria.findFirstOrThrow({
          where: {
            id_empresa: empresa,
            tabela: "permissoes_setor",
            id_registro: antigo.id,
          },
        })
        assert.deepEqual(
          JSON.parse(auditoria.dados_anteriores).recursos,
          anterior,
        )
        assert.deepEqual(JSON.parse(auditoria.dados_novos).recursos, [
          "ESTOQUE",
        ])
      },
    )
    const outroVinculo = await prisma.usuario_empresa.create({
      data: {
        id_usuario: usuarios.multi.id,
        id_empresa: empresa,
        id_cargo: cargo.id,
        id_setor: setor.id,
      },
    })
    cenario.vinculos.push(outroVinculo.id)
    const perfilMantido = await login(usuarios.multi)
    await t.test(
      "perda de perfil revoga acesso e renovação mesmo após restaurar o recurso",
      async () => {
        assert.equal(pessoa.role, "VENDAS")
        const repetidas = await Promise.all([put([]), put([])])
        assert.deepEqual(
          repetidas.map((r) => r.status),
          [200, 200],
        )
        assert.equal(await acesso(pessoa), 401)
        assert.equal(await acesso(perfilMantido), 200)
        assert.equal((await put(["CLIENTES"])).status, 200)
        // A resposta pode ter se perdido depois do commit.
        assert.equal((await put(["CLIENTES"])).status, 200)
        assert.equal(await acesso(pessoa), 401)
        const refresh = await fetch(http.base + "/api/auth/refresh", {
          method: "POST",
          headers: { Cookie: pessoa.cookie },
        })
        assert.equal(refresh.status, 401)
        assert.equal(await acesso(independente), 200)
        assert.equal(await acesso(admin), 200)
        const registros = await eventos()
        assert.equal(registros.length, 2)
        assert.equal(registros[0].id_usuario, gestor.id)
        assert.deepEqual(JSON.parse(registros[0].dados_anteriores).recursos, [
          "CLIENTES",
        ])
        assert.deepEqual(JSON.parse(registros[0].dados_novos).recursos, [])
      },
    )
    await t.test(
      "inativação delegada não muda perfis e reativação não recupera sessões antigas",
      async () => {
        const sessao = await login(usuarios.vendas)
        const operador = await login(usuarios.estoque)
        const vinculo = await prisma.usuario_empresa.findFirstOrThrow({
          where: { id_usuario: usuarios.estoque.id, id_empresa: empresa },
        })
        await prisma.permissoes_usuario.create({
          data: {
            id_usuario_empresa: vinculo.id,
            recurso: "SETORES",
            pode_editar: true,
            pode_excluir: true,
          },
        })
        const alterar = (autor, ativo) =>
          fetch(http.base + "/api/setores/" + setor.id, {
            method: "PATCH",
            headers: {
              ...autor.headers,
              "Content-Type": "application/json",
              "X-Empresa-Id": String(empresa),
            },
            body: JSON.stringify({ ativo }),
          })
        assert.equal((await alterar(operador, false)).status, 403)
        assert.equal(await acesso(sessao), 200)
        assert.equal((await alterar(admin, false)).status, 200)
        assert.equal(await acesso(sessao), 401)
        assert.equal((await alterar(admin, true)).status, 200)
        assert.equal(await acesso(sessao), 401)
        assert.equal(await acesso(perfilMantido), 200)
        const registros = await prisma.auditoria.count({
          where: {
            id_empresa: empresa,
            tabela: "setores",
            id_registro: setor.id,
          },
        })
        assert.equal(registros, 2)
      },
    )
    await t.test(
      "permissão ou sessão removida após a autorização inicial impede a gravação",
      async () => {
        const nova = await login(usuarios.vendas)
        // O autor ainda é administrador em outra empresa, mas não nesta.
        const multi = usuarios.multi
        await prisma.usuario_empresa.updateMany({
          where: { id_usuario: multi.id, id_empresa: empresas[2].id },
          data: { nivel_acesso: "EMPRESA" },
        })
        const vinculo = await prisma.usuario_empresa.update({
          where: { id: outroVinculo.id },
          data: { nivel_acesso: "EMPRESA" },
        })
        const sessao = await login(multi)
        const contexto = {
          idUsuario: multi.id,
          idEmpresa: empresa,
          administrador: true,
        }
        await prisma.usuario_empresa.update({
          where: { id: vinculo.id },
          data: { nivel_acesso: "USUARIO" },
        })
        assert.equal(await acesso(sessao), 200)
        const token = sessao.headers.Authorization.slice(7)
        await assert.rejects(
          consultarRecursosSetor(contexto, setor.id, token),
          { status: 403 },
        )
        await assert.rejects(
          substituirRecursosSetor(contexto, setor.id, [], token),
          { status: 403 },
        )
        assert.equal(await acesso(nova), 200)
        assert.equal((await eventos()).length, 2)
        assert.equal(
          await prisma.permissoes_setor.count({
            where: { id_setor: setor.id, recurso: "CLIENTES" },
          }),
          1,
        )
        const logout = await fetch(http.base + "/api/auth/logout", {
          method: "POST",
          headers: { ...admin.headers, Cookie: admin.cookie },
        })
        assert.equal(logout.status, 200)
        assert.equal((await consultar()).status, 401)
        await assert.rejects(
          substituirRecursosSetor(
            { ...contexto, idUsuario: gestor.id },
            externo.id,
            [],
            admin.headers.Authorization.slice(7),
          ),
          { status: 401 },
        )
        await assert.rejects(
          salvar(
            {
              ...contexto,
              idUsuario: gestor.id,
              pode: { editar: true, excluir: true },
            },
            "setor",
            { ativo: false },
            setor.id,
            admin.headers.Authorization.slice(7),
          ),
          { status: 401 },
        )
        assert.equal(
          (await prisma.setores.findUniqueOrThrow({ where: { id: setor.id } }))
            .status,
          "ATIVO",
        )
        await assert.rejects(
          substituirRecursosSetor(
            { ...contexto, idUsuario: gestor.id },
            setor.id,
            [],
            admin.headers.Authorization.slice(7),
          ),
          { status: 401 },
        )
        assert.equal((await eventos()).length, 2)
        assert.equal(await acesso(nova), 200)
      },
    )
    await t.test(
      "vínculo legado não recebe perfil de setor ou cargo de outra empresa",
      async () => {
        const { id, email, password } = usuarios.estoque
        const sessoesAntes = await prisma.refresh_tokens.count({
          where: { id_usuario: id },
        })
        const where = { id_usuario: id, id_empresa: empresa }
        const tentarLogin = async () => {
          const r = await fetch(http.base + "/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
          })
          assert.equal(r.status, 401)
          assert.equal(r.headers.has("set-cookie"), false)
        }
        // As chaves estrangeiras legadas validam os IDs separadamente.
        await prisma.permissoes_setor.create({
          data: { id_setor: externo.id, recurso: "CLIENTES" },
        })
        await prisma.usuario_empresa.updateMany({
          where,
          data: { id_setor: externo.id, id_cargo: cargo.id },
        })
        await tentarLogin()
        const estrangeiro = await prisma.cargos.findFirstOrThrow({
          where: { id_empresa: outra, nome: "FINANCEIRO" },
        })
        await prisma.usuario_empresa.updateMany({
          where,
          data: { id_setor: null, id_cargo: estrangeiro.id },
        })
        await tentarLogin()
        assert.equal(
          await prisma.refresh_tokens.count({ where: { id_usuario: id } }),
          sessoesAntes,
        )
      },
    )
  } finally {
    server?.kill()
    try {
      if (cenario) {
        await prisma.auditoria.deleteMany({
          where: { id_empresa: { in: cenario.empresas.map((e) => e.id) } },
        })
        await removerCenarioEmpresas(prisma, cenario)
      }
    } finally {
      await prisma.$disconnect()
      hooks.deregister()
    }
  }
})
