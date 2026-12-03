"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

type Item = {
  idItem: number
  produto: string
  unidade: string
  disponivel: string
}
type Previa = {
  numero: string
  itens: Item[]
  hashEstado: string
  efeitos: {
    credito: string | null
    exigeAprovacao: boolean
    referenciaInconsistente: boolean
  }
}
type Selecao = { idItem: number; quantidade: string }[]
type Props = {
  id: number
  bloqueado: boolean
  requisitar: (url: string, init?: RequestInit) => Promise<Response>
  enviar: (url: string, body: Record<string, unknown>) => Promise<unknown>
}

export function SolicitarVenda({ id, bloqueado, requisitar, enviar }: Props) {
  const [itens, setItens] = useState<Item[]>([])
  const [quantidades, setQuantidades] = useState<Record<number, string>>({})
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [selecao, setSelecao] = useState<Selecao>()
  const [motivo, setMotivo] = useState("")
  const [erro, setErro] = useState("")
  const [carregando, setCarregando] = useState(false)
  const url = `/api/vendas/${id}/cancelamentos`

  async function consultar(parcial = false) {
    setPrevia(null)
    setErro("")
    setCarregando(true)
    const dados = Object.entries(quantidades)
      .filter(([, q]) => q.trim())
      .map(([item, q]) => ({
        idItem: Number(item),
        quantidade: q.trim().replace(",", "."),
      }))
    try {
      const resposta = await requisitar(
        `${url}/previa`,
        parcial
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ itens: dados }),
            }
          : undefined,
      )
      const body = await resposta.json()
      if (!resposta.ok) throw new Error(body.error)
      const p = body.data as Previa
      setItens(p.itens)
      setPrevia(p)
      setSelecao(parcial ? dados : undefined)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <section className="space-y-3 rounded-md border p-4">
      <h2 className="font-semibold">Solicitar cancelamento da venda</h2>
      <Button
        variant="outline"
        disabled={bloqueado || carregando}
        onClick={() => consultar()}
      >
        Consultar venda e cancelamento integral
      </Button>
      {erro && <p role="alert">{erro}</p>}
      {itens.length > 0 && (
        <fieldset disabled={bloqueado || carregando} className="grid gap-2">
          <legend>
            Para cancelamento parcial, informe somente as quantidades desejadas.
          </legend>
          {itens
            .filter((i) => Number(i.disponivel) > 0)
            .map((i) => (
              <label key={i.idItem} className="grid gap-1 text-sm">
                {i.produto} · até {i.disponivel} {i.unidade}
                <Input
                  inputMode="decimal"
                  placeholder="Quantidade a cancelar"
                  value={quantidades[i.idItem] ?? ""}
                  onChange={(e) => {
                    setQuantidades((v) => ({
                      ...v,
                      [i.idItem]: e.target.value,
                    }))
                    setPrevia(null)
                  }}
                />
              </label>
            ))}
          <Button variant="outline" onClick={() => consultar(true)}>
            Conferir cancelamento parcial
          </Button>
        </fieldset>
      )}
      {previa && (
        <div className="grid gap-2">
          <p>
            Venda {previa.numero} ·{" "}
            {selecao
              ? "Cancelamento parcial"
              : "Cancelamento das quantidades restantes"}{" "}
            {previa.efeitos.credito !== null && (
              <>
                · Crédito previsto{" "}
                {new Intl.NumberFormat("pt-BR", {
                  style: "currency",
                  currency: "BRL",
                }).format(Number(previa.efeitos.credito))}
              </>
            )}
          </p>
          {previa.efeitos.referenciaInconsistente ? (
            <p>
              O histórico da venda precisa de regularização para concluir o
              cancelamento.
            </p>
          ) : (
            previa.efeitos.exigeAprovacao && (
              <p>A solicitação seguirá para aprovação gerencial.</p>
            )
          )}
          <label className="grid gap-1 text-sm">
            Motivo
            <Textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={255}
            />
          </label>
          <Button
            disabled={bloqueado || carregando || !motivo.trim()}
            onClick={async () => {
              setCarregando(true)
              try {
                await enviar(url, {
                  motivo,
                  hashEstado: previa.hashEstado,
                  ...(selecao ? { itens: selecao } : {}),
                })
              } finally {
                setCarregando(false)
              }
            }}
          >
            Solicitar cancelamento
          </Button>
        </div>
      )}
    </section>
  )
}
