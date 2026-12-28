import { expect, it, vi } from "vitest"
import {
  PermissoesDesatualizadas,
  substituirRecursos,
  type Requisitar,
} from "@/features/setores/api"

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
    ["/api/setores/4/recursos", "GET", "3"],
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

it("confere no servidor quando só o corpo da resposta 200 se perde", async () => {
  const atual = { ...setor, recursos: ["CLIENTES"] }
  const requisitar = vi
    .fn<Requisitar>()
    .mockResolvedValueOnce(new Response('{"setor":'))
    .mockResolvedValueOnce(Response.json({ setor: atual }))
  await expect(
    substituirRecursos(requisitar, 3, setor, atual.recursos),
  ).resolves.toEqual(atual)
  expect(requisitar).toHaveBeenCalledTimes(2)
  expect(JSON.parse(String(requisitar.mock.calls[0][1]?.body))).toEqual({
    anteriores: setor.recursos,
    recursos: atual.recursos,
  })
})

it.each([408, 502, 503, 504])(
  "consulta a gravação sem reenviar após HTTP %i",
  async (status) => {
    const atual = { ...setor, recursos: ["CLIENTES"] }
    const requisitar = vi
      .fn<Requisitar>()
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(Response.json({ setor: atual }))
    await expect(
      substituirRecursos(requisitar, 3, setor, atual.recursos),
    ).resolves.toEqual(atual)
    expect(
      requisitar.mock.calls.map(([, opcoes]) => opcoes?.method ?? "GET"),
    ).toEqual(["PUT", "GET"])
  },
)

it("confere uma vez após expirar a gravação e limita também a espera pela leitura", async () => {
  vi.useFakeTimers()
  try {
    const requisitar = vi.fn<Requisitar>(() => new Promise(() => {}))
    const resultado = expect(
      substituirRecursos(requisitar, 3, setor, []),
    ).rejects.toBeInstanceOf(PermissoesDesatualizadas)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(
      requisitar.mock.calls.map(([, opcoes]) => opcoes?.method ?? "GET"),
    ).toEqual(["PUT", "GET"])
    expect(requisitar.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(requisitar.mock.calls[1][1]?.signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(15_000)
    await resultado
    expect(requisitar.mock.calls[1][1]?.signal?.aborted).toBe(true)
    expect(requisitar).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it("não libera reenvio se a consulta ainda mostrar o estado anterior ao PUT", async () => {
  vi.useFakeTimers()
  try {
    const envio = Promise.withResolvers<Response>()
    const requisitar = vi
      .fn<Requisitar>()
      .mockReturnValueOnce(envio.promise)
      .mockResolvedValueOnce(Response.json({ setor }))
    const resultado = substituirRecursos(requisitar, 3, setor, [])
    const erro = expect(resultado).rejects.toBeInstanceOf(
      PermissoesDesatualizadas,
    )
    await vi.advanceTimersByTimeAsync(15_000)
    await erro
    await expect(resultado).rejects.toThrow(/Fechar não cancela/)
    envio.resolve(Response.json({ setor: { ...setor, recursos: [] } }))
    expect(requisitar).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it("confere a gravação mesmo se a leitura do corpo ficar pendente", async () => {
  vi.useFakeTimers()
  try {
    const atual = { ...setor, recursos: ["CLIENTES"] }
    const requisitar = vi
      .fn<Requisitar>()
      .mockResolvedValueOnce(new Response(new ReadableStream()))
      .mockResolvedValueOnce(Response.json({ setor: atual }))
    const resultado = substituirRecursos(requisitar, 3, setor, atual.recursos)
    await vi.advanceTimersByTimeAsync(15_000)
    await expect(resultado).resolves.toEqual(atual)
    expect(requisitar).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it("exige nova leitura ao perder a confirmação ou encontrar edição concorrente", async () => {
  const requisitar = vi
    .fn<Requisitar>()
    .mockRejectedValueOnce(new TypeError("rede"))
    .mockRejectedValueOnce(new TypeError("rede"))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
  for (let i = 0; i < 2; i++)
    await expect(
      substituirRecursos(requisitar, 3, setor, []),
    ).rejects.toBeInstanceOf(PermissoesDesatualizadas)
  expect(requisitar).toHaveBeenCalledTimes(3)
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
