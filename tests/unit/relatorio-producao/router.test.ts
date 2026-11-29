import { beforeEach, expect, it, vi } from "vitest"
import { HttpError } from "../../../src/lib/api/errors"
import { ProducaoError } from "../../../src/modules/producao/producao.repository"
import { relatorioProducaoHandler } from "../../../src/modules/relatorio-producao/router"

const { autorizar, consultar } = vi.hoisted(() => ({
  autorizar: vi.fn(),
  consultar: vi.fn(),
}))

vi.mock("../../../src/modules/producao/producao.authorization", () => ({
  autorizar,
}))
vi.mock(
  "../../../src/modules/relatorio-producao/relatorio-producao.repository",
  () => ({ consultarRelatorioProducao: consultar }),
)

const request = () =>
  new Request(
    "http://localhost/api/relatorios/producao?data_inicial=2026-11-01&data_final=2026-11-28",
  )

beforeEach(() => {
  autorizar.mockResolvedValue({ idUsuario: 1, idEmpresa: 10 })
})

it("preserva o 429 do autorizador sem consultar o relatório", async () => {
  const mensagem = "Limite de requisições excedido. Tente novamente em breve."
  autorizar.mockRejectedValue(new HttpError(429, mensagem))

  const response = await relatorioProducaoHandler(request())

  expect(response.status).toBe(429)
  expect(await response.json()).toEqual({ error: mensagem })
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  expect(consultar).not.toHaveBeenCalled()
})

it("preserva os erros de autorização de produção", async () => {
  autorizar.mockRejectedValue(new ProducaoError(403, "Acesso negado."))

  const response = await relatorioProducaoHandler(request())

  expect(response.status).toBe(403)
  expect(await response.json()).toEqual({ error: "Acesso negado." })
  expect(consultar).not.toHaveBeenCalled()
})

it("mantém erros internos genéricos sem expor detalhes do banco", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  consultar.mockRejectedValue(new Error("SQL com detalhes privados"))

  const response = await relatorioProducaoHandler(request())

  expect(response.status).toBe(500)
  expect(await response.json()).toEqual({
    error: "Não foi possível consultar o relatório de produção.",
  })
})

it("consulta somente a empresa autorizada e valida os filtros", async () => {
  const resultado = { dados: [], resumo: {}, paginacao: {} }
  consultar.mockResolvedValue(resultado)

  const response = await relatorioProducaoHandler(request())

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual(resultado)
  expect(consultar).toHaveBeenCalledExactlyOnceWith(10, {
    data_inicial: "2026-11-01",
    data_final: "2026-11-28",
    pagina: 1,
    limite: 20,
  })
})
