import { expect, it, vi } from "vitest"
import { substituirRecursos, type Requisitar } from "@/features/setores/api"

const setor = {
  id: 4,
  nome: "Atendimento",
  tipo: "Outro",
  ativo: true,
  descricao: null,
  recursos: ["ESTOQUE"],
}

it("confere o resultado na mesma empresa após perda de resposta sem repetir o PUT", async () => {
  const atual = { ...setor, recursos: ["CLIENTES", "PEDIDOS"] }
  const requisitar = vi
    .fn<Requisitar>()
    .mockRejectedValueOnce(new TypeError("rede"))
    .mockResolvedValueOnce(Response.json({ setor: atual }))
  await expect(
    substituirRecursos(requisitar, 3, setor, ["PEDIDOS", "CLIENTES"]),
  ).resolves.toEqual(atual)
  expect(
    requisitar.mock.calls.map(([url, init]) => [
      url,
      init?.method ?? "GET",
      new Headers(init?.headers).get("X-Empresa-Id"),
    ]),
  ).toEqual([
    ["/api/setores/4/recursos", "PUT", "3"],
    ["/api/setores/4", "GET", "3"],
  ])
})

it("não confirma uma gravação sem verificar o setor e os recursos", async () => {
  for (const retorno of [
    setor,
    { ...setor, id: 7, recursos: ["PEDIDOS"] },
    { ...setor, recursos: ["CLIENTES"] },
  ]) {
    const requisitar = vi
      .fn<Requisitar>()
      .mockRejectedValueOnce(new TypeError("rede"))
      .mockResolvedValueOnce(Response.json({ setor: retorno }))
    await expect(
      substituirRecursos(requisitar, 3, setor, ["PEDIDOS"]),
    ).rejects.toThrow(/conexão|Reabra/)
    expect(requisitar).toHaveBeenCalledTimes(2)
  }
})

it("respeita a recusa do servidor e a troca de empresa durante o envio", async () => {
  const requisitar = vi
    .fn<Requisitar>()
    .mockResolvedValueOnce(
      Response.json({ error: "Acesso negado" }, { status: 403 }),
    )
    .mockRejectedValueOnce(new DOMException("Empresa alterada", "AbortError"))
  await expect(substituirRecursos(requisitar, 3, setor, [])).rejects.toThrow(
    "Acesso negado",
  )
  await expect(substituirRecursos(requisitar, 3, setor, [])).rejects.toThrow(
    "Empresa alterada",
  )
  expect(requisitar).toHaveBeenCalledTimes(2)
})
