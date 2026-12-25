// @vitest-environment jsdom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { FormularioLogin } from "@/features/autenticacao/components/formulario-login"

const entrar = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock("@/features/autenticacao/provedor-autenticacao", () => ({
  useAutenticacao: () => ({ entrar }),
}))

it("descarta a recusa anterior ao corrigir o login e revalidar o e-mail", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const host = document.createElement("div")
  document.body.appendChild(host)
  const root = createRoot(host)
  const preencher = async (id: string, valor: string) => {
    const input = host.querySelector<HTMLInputElement>("#" + id)!
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, valor)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  try {
    entrar.mockRejectedValueOnce(new Error("Acesso recusado."))
    await act(async () => root.render(createElement(FormularioLogin)))
    const form = host.querySelector("form")!
    await preencher("usuario", "operador@exemplo.test")
    await preencher("senha", "teste")
    await act(async () => form.requestSubmit())
    expect(host.textContent).toContain("Acesso recusado.")
    expect(host.querySelector<HTMLInputElement>("#senha")!.value).toBe("")
    expect(document.activeElement).toBe(host.querySelector("#senha"))
    await preencher("usuario", "operador")
    await preencher("senha", "teste")
    await act(async () => form.requestSubmit())
    expect(host.textContent).toContain("Informe um e-mail válido.")
    expect(host.textContent).not.toContain("Acesso recusado.")
    expect(entrar).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
