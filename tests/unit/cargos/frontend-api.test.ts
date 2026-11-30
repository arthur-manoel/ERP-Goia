import { expect, it, vi } from "vitest"
import {
  alterarStatusCargo,
  consultarCargo,
  criarFonteCargos,
  salvarCargo,
} from "@/features/cargos/api"

const cargo = {
  id: 3,
  id_empresa: 10,
  nome: "Produção",
  descricao: "Planejamento",
  status: "ATIVO" as const,
  quantidade_usuarios: 2,
}
const etag = '"' + "a".repeat(64) + '"'
const revisao = { cargo, etag }
const parametros = {
  pagina: 2,
  limite: 10,
  busca: "Produção",
  filtros: { status: "ATIVO" },
  ordenacao: { campo: "nome", direcao: "desc" as const },
}
const pagina = {
  data: [cargo],
  page: 2,
  limit: 10,
  total: 11,
  totalPages: 2,
}
const resposta = (data: unknown, tag?: string) =>
  Response.json(
    { success: true, data },
    { headers: tag ? { ETag: tag } : undefined },
  )

it("usa busca, paginação e ordenação do PR #156 com a empresa da sessão", async () => {
  const requisitar = vi.fn().mockResolvedValue(resposta(pagina))
  const signal = new AbortController().signal
  const resultado = await criarFonteCargos(requisitar, 10).buscar(
    parametros,
    signal,
  )
  const [url, init] = requisitar.mock.calls[0]
  expect(
    Object.fromEntries(new URL(url, "http://localhost").searchParams),
  ).toEqual({
    search: "Produção",
    sortBy: "nome",
    sortOrder: "desc",
    page: "2",
    limit: "10",
    status: "ATIVO",
  })
  expect(init).toEqual({ signal, headers: { "X-Empresa-Id": "10" } })
  expect(resultado).toMatchObject({ itens: [cargo], pagina: 2, total: 11 })
})

it("rejeita listagem ou detalhe fora do contexto e detalhe sem ETag", async () => {
  const requisitar = vi
    .fn()
    .mockResolvedValueOnce(resposta(pagina))
    .mockResolvedValueOnce(resposta({ ...cargo, id: 8 }, etag))
    .mockResolvedValueOnce(resposta(cargo))
  await expect(
    criarFonteCargos(requisitar, 20).buscar(
      parametros,
      new AbortController().signal,
    ),
  ).rejects.toThrow("fora do contexto")
  await expect(consultarCargo(requisitar, 10, 3)).rejects.toThrow(
    "fora do contexto",
  )
  await expect(consultarCargo(requisitar, 10, 3)).rejects.toThrow("versão")
})

it("envia a empresa no cadastro e edita somente os campos alterados com o ETag consultado", async () => {
  const requisitar = vi
    .fn()
    .mockResolvedValueOnce(resposta(cargo))
    .mockResolvedValueOnce(resposta(cargo, etag))
    .mockResolvedValueOnce(resposta({ ...cargo, descricao: null }))
  await salvarCargo(requisitar, 10, { nome: cargo.nome, descricao: null })
  const detalhe = await consultarCargo(requisitar, 10, cargo.id)
  await salvarCargo(
    requisitar,
    10,
    { nome: cargo.nome, descricao: null },
    detalhe,
  )
  await salvarCargo(requisitar, 10, cargo, detalhe)

  const [cadastro, consulta, edicao] = requisitar.mock.calls
  expect(cadastro[0]).toBe("/api/cargos")
  expect(cadastro[1].method).toBe("POST")
  expect(JSON.parse(cadastro[1].body)).toEqual({
    id_empresa: 10,
    nome: cargo.nome,
    descricao: null,
  })
  expect(consulta[0]).toBe("/api/cargos/3")
  expect(edicao[0]).toBe("/api/cargos/3")
  expect(edicao[1].method).toBe("PATCH")
  expect(edicao[1].headers["If-Match"]).toBe(etag)
  expect(JSON.parse(edicao[1].body)).toEqual({ descricao: null })
  expect(requisitar).toHaveBeenCalledTimes(3)
})

it("envia DELETE e POST no endpoint de reativação com a revisão confirmada", async () => {
  const inativo = { ...cargo, status: "INATIVO" as const }
  const requisitar = vi
    .fn()
    .mockResolvedValueOnce(resposta(inativo))
    .mockResolvedValueOnce(resposta(cargo))
  await alterarStatusCargo(requisitar, 10, revisao)
  await alterarStatusCargo(requisitar, 10, { cargo: inativo, etag })

  const headers = { "X-Empresa-Id": "10", "If-Match": etag }
  expect(requisitar.mock.calls).toEqual([
    ["/api/cargos/3", { method: "DELETE", headers }],
    ["/api/cargos/3/ativar", { method: "POST", headers }],
  ])
})

it("preserva o erro de conflito devolvido pela API", async () => {
  const error = "O cargo mudou. Consulte a versão atual e tente novamente."
  const requisitar = vi
    .fn()
    .mockResolvedValue(
      Response.json({ success: false, error }, { status: 409 }),
    )
  await expect(
    salvarCargo(requisitar, 10, { nome: "Vendas", descricao: null }, revisao),
  ).rejects.toThrow(error)
})
