"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAutenticacao } from "@/features/autenticacao/provedor-autenticacao"
import type { OpcoesPedidos } from "@/features/pedidos/api"

type Opcao = { id: number; nome: string }
type Opcoes = OpcoesPedidos & {
  locais: Opcao[]
  categorias: Opcao[]
  contas: Opcao[]
  hoje: string
  condicoes: (Opcao & { numero_parcelas: number; intervalo_dias: number })[]
  formas: string[]
}
type Item = {
  chave: string
  produto: number
  variacao: number | null
  nome: string
  quantidade: string
  preco: string
  grade: OpcoesPedidos["produtos"][number]["variacoes"]
  temGrade: boolean
}
type Venda = {
  id: number
  idPedido: number | null
  idCliente: number | null
  numero: string
  cliente: string | null
  status: string
  statusFinanceiro: string
  versao: string
  total: string
  desconto: string
  frete: string
  acrescimo: string
  items: {
    id: number
    idProduto: number
    idVariacao: number | null
    produto: string
    quantidade: string
    unitario: string
  }[]
}
type Resultado = {
  id: number
  numero: string
  total: string
  recebido: string
  saldo: string
  parcelas: number
}
type Pagamento = { chave: string; forma: string; conta: number; valor: string }
type Checkout = {
  local: number
  categoria: number
  pagamentos: Pagamento[]
  condicao: number
  vencimentos: string[]
}
type Tentativa = {
  chave: string
  caminho: string
  body: object
  checkout?: Checkout
}
type Saldo = { fisica: string; reservada: string; disponivel: string }
type Requisitar = ReturnType<typeof useAutenticacao>["requisitar"]

const dinheiro = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
})
const moeda = (valor: bigint | string) =>
  dinheiro.format(
    typeof valor === "bigint" ? Number(valor) / 100 : Number(valor),
  )
const status: Record<string, string> = {
  RASCUNHO: "Rascunho",
  CONFIRMADA: "Confirmada",
  SEPARACAO: "Em separação",
  FATURADA: "Faturada",
  ENVIADA: "Enviada",
  ENTREGUE: "Concluída",
  CANCELADA: "Cancelada",
  PAGA: "Paga",
  PARCIALMENTE_PAGA: "Parcialmente paga",
  NAO_FATURADA: "Não faturada",
  PARCIALMENTE_FATURADA: "Parcialmente faturada",
}
const formasLegiveis: Record<string, string> = {
  DINHEIRO: "Dinheiro",
  PIX: "PIX",
  CARTAO_CREDITO: "Cartão de crédito",
  CARTAO_DEBITO: "Cartão de débito",
  BOLETO: "Boleto",
  TRANSFERENCIA: "Transferência",
  CHEQUE: "Cheque",
  OUTRO: "Outro",
}
const rotulo = (v: string) => status[v] ?? v.replaceAll("_", " ").toLowerCase()
const campoSelecao = "h-9 w-full rounded-md border bg-background px-2 text-sm"
const normalizar = (v: string) => v.trim().replace(",", ".")
function inteiro(v: string, casas: number) {
  const n = normalizar(v)
  if (!new RegExp(`^\\d{1,${15 - casas}}(?:\\.\\d{1,${casas}})?$`).test(n))
    return null
  const [parte, fracao = ""] = n.split(".")
  return BigInt(parte + fracao.padEnd(casas, "0"))
}

function Campo({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {texto}
      {children}
    </label>
  )
}

function Seletor({
  valor,
  onChange,
  opcoes,
  vazio,
}: {
  valor: number
  onChange: (id: number) => void
  opcoes: Opcao[]
  vazio: string
}) {
  return (
    <select
      className={campoSelecao}
      value={valor}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      <option value={0}>{vazio}</option>
      {opcoes.map((o) => (
        <option key={o.id} value={o.id}>
          {o.nome}
        </option>
      ))}
    </select>
  )
}

class ErroResposta extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codigo?: string,
  ) {
    super(message)
  }
}
async function ler<T>(resposta: Response): Promise<T> {
  const json = await resposta.json()
  if (!resposta.ok)
    throw new ErroResposta(
      json.error ?? "Não foi possível concluir a operação.",
      resposta.status,
      json.code,
    )
  return json as T
}

function EstoqueItem({
  item,
  local,
  consultar,
}: {
  item: Item
  local: number
  consultar: Requisitar
}) {
  const [saldo, setSaldo] = useState<Saldo | string | null>(null)
  useEffect(() => {
    if (!local || (item.temGrade && !item.variacao)) return
    const controle = new AbortController()
    consultar(
      `/api/vendas/disponibilidade?produto=${item.produto}&local=${local}${item.variacao ? `&variacao=${item.variacao}` : ""}`,
      { signal: controle.signal },
    )
      .then(ler<Saldo>)
      .then((v) => {
        if (!controle.signal.aborted) setSaldo(v)
      })
      .catch((e: Error) => {
        if (!controle.signal.aborted) setSaldo(e.message)
      })
    return () => controle.abort()
  }, [consultar, item.produto, item.variacao, item.temGrade, local])
  if (!local || (item.temGrade && !item.variacao)) return null
  return (
    <p className="text-sm" aria-live="polite">
      {typeof saldo === "string" ? (
        saldo
      ) : saldo ? (
        <>
          <strong>Disponível para venda: {saldo.disponivel}</strong> · Físico:{" "}
          {saldo.fisica} · Reservado: {saldo.reservada}
        </>
      ) : (
        "Consultando disponibilidade…"
      )}
    </p>
  )
}

export function TelaPdv() {
  const { empresa, usuario, requisitar } = useAutenticacao()
  if (!empresa || !usuario)
    return <p>Selecione a empresa para abrir Vendas da Loja.</p>
  return (
    <VendasLoja
      key={`${usuario.id}:${empresa.id}`}
      empresa={empresa.id}
      usuario={String(usuario.id)}
      requisitar={requisitar}
    />
  )
}

function VendasLoja({
  empresa,
  usuario,
  requisitar,
}: {
  empresa: number
  usuario: string
  requisitar: Requisitar
}) {
  const storage = `erp:vendas-loja:${usuario}:${empresa}`
  const [tentativa, setTentativa] = useState<Tentativa | null>(() => {
    try {
      return JSON.parse(
        sessionStorage.getItem(storage) ?? "null",
      ) as Tentativa | null
    } catch {
      return null
    }
  })
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null)
  const [catalogo, setCatalogo] = useState<OpcoesPedidos["produtos"]>([])
  const [vendas, setVendas] = useState<Venda[]>([])
  const [busca, setBusca] = useState("")
  const [buscaCliente, setBuscaCliente] = useState("")
  const [clientes, setClientes] = useState<OpcoesPedidos["clientes"]>([])
  const erroRef = useRef<HTMLParagraphElement>(null)
  const [selecionado, setSelecionado] = useState(0)
  const [editando, setEditando] = useState<Venda | null>(null)
  const [aberto, setAberto] = useState(false)
  const [cliente, setCliente] = useState(0)
  const [local, setLocal] = useState(0)
  const [itens, setItens] = useState<Item[]>([])
  const [desconto, setDesconto] = useState("")
  const [frete, setFrete] = useState("")
  const [acrescimo, setAcrescimo] = useState("")
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([])
  const [categoria, setCategoria] = useState(0)
  const [condicao, setCondicao] = useState(0)
  const [vencimentos, setVencimentos] = useState<string[]>([])
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [mensagem, setMensagem] = useState("")
  const [erro, setErro] = useState("")
  const [erroConsulta, setErroConsulta] = useState("")
  const [erroFinanceiro, setErroFinanceiro] = useState("")
  const [ocupado, setOcupado] = useState(false)
  const [revisao, atualizar] = useState(0)
  const rodando = useRef(false)

  const consultar = useCallback<Requisitar>(
    (url, init) => {
      const headers = new Headers(init?.headers)
      headers.set("X-Empresa-Id", String(empresa))
      return requisitar(url, { ...init, headers })
    },
    [empresa, requisitar],
  )

  useEffect(() => {
    const c = new AbortController()
    consultar("/api/vendas", { signal: c.signal })
      .then(ler<{ dados: Venda[] }>)
      .then((v) => {
        if (!c.signal.aborted) setVendas(v.dados)
      })
      .catch((e: Error) => {
        if (!c.signal.aborted) setErroConsulta(e.message)
      })
    consultar("/api/vendas/opcoes?financeiro=1", { signal: c.signal })
      .then(ler<Opcoes>)
      .then((v) => {
        if (!c.signal.aborted) {
          setOpcoes(v)
          setErroFinanceiro("")
        }
      })
      .catch(async (e: Error) => {
        if (c.signal.aborted) return
        setErroFinanceiro(e.message)
        try {
          const v = await ler<Opcoes>(
            await consultar("/api/vendas/opcoes", { signal: c.signal }),
          )
          if (!c.signal.aborted) setOpcoes(v)
        } catch (falha) {
          if (!c.signal.aborted) setErroConsulta((falha as Error).message)
        }
      })
    return () => c.abort()
  }, [consultar, revisao])

  useEffect(() => {
    const c = new AbortController()
    const timer = setTimeout(() => {
      consultar(`/api/vendas/opcoes?busca=${encodeURIComponent(busca)}`, {
        signal: c.signal,
      })
        .then(ler<Opcoes>)
        .then((v) => {
          if (!c.signal.aborted) setCatalogo(v.produtos)
        })
        .catch((e: Error) => {
          if (!c.signal.aborted) setErroConsulta(e.message)
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [busca, consultar])

  useEffect(() => {
    const controle = new AbortController()
    const timer = setTimeout(() => {
      consultar(
        `/api/vendas/opcoes?cliente=${encodeURIComponent(buscaCliente)}`,
        { signal: controle.signal },
      )
        .then(ler<Opcoes>)
        .then((v) => {
          if (!controle.signal.aborted) setClientes(v.clientes)
        })
        .catch((e: Error) => {
          if (!controle.signal.aborted) setErroConsulta(e.message)
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controle.abort()
    }
  }, [buscaCliente, consultar])
  useEffect(() => {
    if (erro) erroRef.current?.focus()
  }, [erro])

  const subtotal = itens.reduce(
    (v, item) =>
      v +
      ((inteiro(item.quantidade, 3) ?? BigInt(0)) *
        (inteiro(item.preco, 2) ?? BigInt(0)) +
        BigInt(500)) /
        BigInt(1000),
    BigInt(0),
  )
  const total =
    subtotal -
    (inteiro(desconto, 2) ?? BigInt(0)) +
    (inteiro(frete, 2) ?? BigInt(0)) +
    (inteiro(acrescimo, 2) ?? BigInt(0))
  const recebido = pagamentos.reduce(
    (s, p) => s + (inteiro(p.valor, 2) ?? BigInt(0)),
    BigInt(0),
  )
  const restante = total - recebido

  function abrir(venda?: Venda) {
    setEditando(venda ?? null)
    setCliente(venda?.idCliente ?? 0)
    setItens(
      venda?.items.map((item) => {
        const p = opcoes?.produtos.find((o) => o.id === item.idProduto)
        return {
          chave: crypto.randomUUID(),
          produto: item.idProduto,
          nome: item.produto,
          variacao: item.idVariacao,
          quantidade: item.quantidade.replace(".", ","),
          preco: item.unitario.replace(".", ","),
          temGrade: p?.temGrade ?? !!item.idVariacao,
          grade: p?.variacoes ?? [],
        }
      }) ?? [],
    )
    const preencher = (valor?: string) =>
      valor && Number(valor) !== 0 ? valor.replace(".", ",") : ""
    setDesconto(preencher(venda?.desconto))
    setFrete(preencher(venda?.frete))
    setAcrescimo(preencher(venda?.acrescimo))
    setLocal(0)
    setPagamentos([])
    setCondicao(0)
    setCategoria(0)
    setVencimentos([])
    setSelecionado(0)
    setErro("")
    setResultado(null)
    setMensagem("")
    setAberto(true)
    if (venda) {
      const filtro = new URLSearchParams()
      for (const produto of new Set(venda.items.map((item) => item.idProduto)))
        filtro.append("produto", String(produto))
      void consultar(`/api/vendas/opcoes?${filtro}`)
        .then(ler<Opcoes>)
        .then(({ produtos }) =>
          setItens((linhas) =>
            linhas.map((item) => {
              const p = produtos.find((opcao) => opcao.id === item.produto)
              return p
                ? { ...item, grade: p.variacoes, temGrade: p.temGrade }
                : item
            }),
          ),
        )
        .catch((e: Error) => setErroConsulta(e.message))
    }
  }

  function adicionar() {
    const p = catalogo.find((v) => v.id === selecionado)
    if (!p) return
    setItens((linhas) => [
      ...linhas,
      {
        chave: crypto.randomUUID(),
        produto: p.id,
        nome: p.nome,
        variacao: null,
        quantidade: "",
        preco: p.preco.replace(".", ","),
        grade: p.variacoes,
        temGrade: p.temGrade,
      },
    ])
    setSelecionado(0)
  }
  function atualizarItem(chave: string, campos: Partial<Item>) {
    setItens((linhas) =>
      linhas.map((i) => (i.chave === chave ? { ...i, ...campos } : i)),
    )
  }
  function atualizarPagamento(chave: string, campos: Partial<Pagamento>) {
    setPagamentos((linhas) =>
      linhas.map((p) => (p.chave === chave ? { ...p, ...campos } : p)),
    )
  }
  function selecionarPrazo(id: number) {
    setCondicao(id)
    const cond = opcoes?.condicoes.find((v) => v.id === id)
    setVencimentos(
      cond
        ? Array.from(
            { length: Math.min(120, cond.numero_parcelas) },
            (_, i) => {
              const d = new Date(`${opcoes!.hoje}T12:00:00Z`)
              d.setUTCDate(
                d.getUTCDate() + (i + 1) * Math.max(1, cond.intervalo_dias),
              )
              return d.toISOString().slice(0, 10)
            },
          )
        : [],
    )
  }
  function definirTentativa(v: Tentativa | null) {
    if (v) sessionStorage.setItem(storage, JSON.stringify(v))
    else sessionStorage.removeItem(storage)
    setTentativa(v)
  }

  async function enviar<T>(
    operacao: Tentativa,
    recuperando = false,
  ): Promise<T> {
    definirTentativa(operacao)
    try {
      const resposta = await consultar(operacao.caminho, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": operacao.chave,
        },
        body: JSON.stringify(operacao.body),
      })
      const dados = await ler<T>(resposta)
      definirTentativa(null)
      return dados
    } catch (e) {
      if (
        e instanceof ErroResposta &&
        !recuperando &&
        e.status < 500 &&
        e.codigo !== "CONFLITO_TRANSITORIO"
      )
        definirTentativa(null)
      throw e
    }
  }

  async function gravar(confirmar: boolean) {
    if (rodando.current || tentativa) return
    setErro("")
    setMensagem("")
    if (!itens.length) return setErro("Adicione pelo menos um produto.")
    for (const item of itens) {
      if (!(inteiro(item.quantidade, 3) ?? BigInt(0)))
        return setErro(
          `Informe a quantidade de ${item.nome}, com até três casas decimais.`,
        )
      if (inteiro(item.preco, 2) === null)
        return setErro(`Confira o preço de ${item.nome}.`)
      if (item.temGrade && !item.variacao)
        return setErro(`Selecione a variação de ${item.nome}.`)
    }
    if (
      [desconto, frete, acrescimo].some(
        (v) => v.trim() && inteiro(v, 2) === null,
      )
    )
      return setErro(
        "Confira desconto, frete e acréscimo. Use valores com até duas casas decimais.",
      )
    if (confirmar) {
      if (!local || !categoria)
        return setErro("Selecione o estoque da loja e a categoria da venda.")
      if (total <= BigInt(0)) return setErro("Confira o total da venda.")
      if (restante < BigInt(0))
        return setErro(
          "O valor recebido supera o total. Informe apenas o valor que ficará no caixa.",
        )
      if (restante > BigInt(0) && !cliente)
        return setErro("Selecione um cliente para vender a prazo.")
      if (
        restante > BigInt(0) &&
        (!condicao || !vencimentos.length || vencimentos.some((v) => !v))
      )
        return setErro("Selecione a condição a prazo e informe os vencimentos.")
      if (
        pagamentos.some(
          (p) => !p.conta || !p.forma || !(inteiro(p.valor, 2) ?? BigInt(0)),
        )
      )
        return setErro("Preencha a forma, a conta e o valor de cada pagamento.")
    }
    const body = {
      idCliente: cliente || null,
      desconto: Number(normalizar(desconto)),
      frete: Number(normalizar(frete)),
      acrescimo: Number(normalizar(acrescimo)),
      itens: itens.map((i) => ({
        idProduto: i.produto,
        idVariacao: i.variacao,
        quantidade: Number(normalizar(i.quantidade)),
        valorUnitario: Number(normalizar(i.preco)),
      })),
    }
    rodando.current = true
    setOcupado(true)
    try {
      const venda = editando
        ? await ler<Venda>(
            await consultar(`/api/vendas/${editando.id}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "If-Match": editando.versao,
              },
              body: JSON.stringify(body),
            }),
          )
        : await enviar<Venda>({
            chave: crypto.randomUUID(),
            caminho: "/api/vendas",
            checkout: confirmar
              ? { local, categoria, pagamentos, condicao, vencimentos }
              : undefined,
            body,
          })
      setEditando(venda)
      atualizar((n) => n + 1)
      if (confirmar) {
        const final = await enviar<Resultado>({
          chave: crypto.randomUUID(),
          caminho: `/api/vendas/${venda.id}/confirmar`,
          body: {
            versao: venda.versao,
            idLocal: local,
            idCategoria: categoria,
            pagamentos: pagamentos.map((p) => ({
              formaPagamento: p.forma,
              idContaBancaria: p.conta,
              valor: normalizar(p.valor),
            })),
            ...(restante > BigInt(0)
              ? { prazo: { idCondicao: condicao, vencimentos } }
              : {}),
          },
        })
        setResultado(final)
      } else setMensagem(`Rascunho ${venda.numero} salvo.`)
      setAberto(false)
      setItens([])
      setPagamentos([])
      atualizar((n) => n + 1)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      rodando.current = false
      setOcupado(false)
    }
  }

  function restaurarRascunho(venda: Venda, checkout?: Checkout) {
    if (checkout) {
      abrir(venda)
      setLocal(checkout.local)
      setCategoria(checkout.categoria)
      setPagamentos(checkout.pagamentos)
      setCondicao(checkout.condicao)
      setVencimentos(checkout.vencimentos)
      setMensagem(
        "Rascunho e pagamento recuperados. Confira os campos antes de confirmar.",
      )
    } else {
      setMensagem(
        `Rascunho ${venda.numero} recuperado. Abra o rascunho para continuar.`,
      )
      setAberto(false)
      setItens([])
      setPagamentos([])
    }
  }
  async function recuperar() {
    if (!tentativa || rodando.current) return
    rodando.current = true
    setOcupado(true)
    setErro("")
    try {
      if (tentativa.caminho.endsWith("/confirmar")) {
        setResultado(await enviar<Resultado>(tentativa, true))
        setAberto(false)
        setItens([])
        setPagamentos([])
      } else
        restaurarRascunho(
          await enviar<Venda>(tentativa, true),
          tentativa.checkout,
        )
      atualizar((n) => n + 1)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      rodando.current = false
      setOcupado(false)
    }
  }

  async function reconciliar() {
    if (!tentativa || rodando.current) return
    rodando.current = true
    setOcupado(true)
    setErro("")
    try {
      const r = await ler<{ tipo: string; resultado: unknown }>(
        await consultar("/api/vendas/tentativa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chave: tentativa.chave }),
        }),
      )
      definirTentativa(null)
      if (r.tipo === "CONFIRMAR_VENDA_BALCAO") {
        setResultado(r.resultado as Resultado)
        setAberto(false)
        setItens([])
        setPagamentos([])
      } else if (r.tipo === "RASCUNHO_BALCAO") {
        restaurarRascunho(r.resultado as Venda, tentativa.checkout)
      } else
        setMensagem(
          "A tentativa anterior não foi gravada e foi encerrada. Você pode continuar.",
        )
      atualizar((n) => n + 1)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      rodando.current = false
      setOcupado(false)
    }
  }

  async function excluir(venda: Venda) {
    if (
      !window.confirm(`Excluir o rascunho ${venda.numero}?`) ||
      rodando.current
    )
      return
    rodando.current = true
    setOcupado(true)
    setErro("")
    try {
      await ler(
        await consultar(`/api/vendas/${venda.id}`, { method: "DELETE" }),
      )
      atualizar((n) => n + 1)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      rodando.current = false
      setOcupado(false)
    }
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!opcoes || ocupado || !!tentativa || aberto}
          onClick={() => abrir()}
        >
          Nova venda
        </Button>
        <Link className="text-sm underline" href="/vendas/historico">
          Histórico de vendas
        </Link>
        <Link
          className="text-sm underline"
          href="/vendas/pedidos/cancelamentos"
        >
          Acompanhar cancelamentos
        </Link>
      </div>
      {erroConsulta && (
        <p role="alert">
          {erroConsulta}{" "}
          <Button
            variant="outline"
            onClick={() => {
              setErroConsulta("")
              atualizar((n) => n + 1)
            }}
          >
            Atualizar
          </Button>
        </p>
      )}
      {!opcoes && !erroConsulta && (
        <p role="status">Carregando opções da loja…</p>
      )}
      {mensagem && <p role="status">{mensagem}</p>}
      {resultado && (
        <p role="status">
          <strong>Venda {resultado.numero} concluída.</strong> Total{" "}
          {moeda(resultado.total)} · Recebido {moeda(resultado.recebido)} ·
          Valor restante {moeda(resultado.saldo)}
          {resultado.parcelas > 0 &&
            ` em ${resultado.parcelas} parcela(s)`}.{" "}
          <Link className="underline" href="/vendas/historico">
            Abrir histórico
          </Link>
        </p>
      )}
      {tentativa && (
        <div className="rounded-md border p-3" aria-live="polite">
          <p>
            O resultado da tentativa ainda precisa ser confirmado. Recupere a
            mesma operação antes de iniciar outra venda.
          </p>
          <Button onClick={recuperar} disabled={ocupado}>
            Repetir a mesma tentativa
          </Button>
          <Button variant="outline" onClick={reconciliar} disabled={ocupado}>
            Conferir e encerrar tentativa
          </Button>
        </div>
      )}
      {erro && (
        <p
          ref={erroRef}
          tabIndex={-1}
          role="alert"
          className="text-destructive"
        >
          {erro}
        </p>
      )}
      {aberto && opcoes && (
        <form
          className="grid gap-5 rounded-lg border p-4"
          onSubmit={(e) => {
            e.preventDefault()
            void gravar(true)
          }}
        >
          <h2 className="text-lg font-semibold">
            {editando ? `Rascunho ${editando.numero}` : "Nova venda"}
          </h2>
          <fieldset disabled={ocupado || !!tentativa} className="grid gap-4">
            <section className="grid gap-2" aria-label="Cliente">
              <h3 className="font-semibold">Cliente</h3>
              <Campo texto="Filtrar clientes">
                <Input
                  value={buscaCliente}
                  onChange={(e) => setBuscaCliente(e.target.value)}
                  placeholder="Nome do cliente"
                />
              </Campo>
              <Campo texto="Cliente">
                <Seletor
                  valor={cliente}
                  onChange={setCliente}
                  vazio="Consumidor final"
                  opcoes={[
                    ...clientes.map((c) => ({
                      id: c.id,
                      nome: c.nome_razao_social,
                    })),
                    ...(cliente && !clientes.some((c) => c.id === cliente)
                      ? [
                          {
                            id: cliente,
                            nome:
                              editando?.idCliente === cliente &&
                              editando.cliente
                                ? editando.cliente
                                : "Cliente selecionado",
                          },
                        ]
                      : []),
                  ]}
                />
              </Campo>
            </section>
            <section className="grid gap-3" aria-label="Produtos">
              <h3 className="font-semibold">Produtos</h3>
              <Campo texto="Estoque da loja">
                <Seletor
                  valor={local}
                  onChange={setLocal}
                  opcoes={opcoes.locais}
                  vazio="Selecione o local de saída"
                />
              </Campo>
              <Campo texto="Buscar por nome ou código">
                <Input
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value)
                    setSelecionado(0)
                  }}
                  maxLength={100}
                />
              </Campo>
              <div className="flex flex-wrap items-end gap-2">
                <Campo texto="Produto">
                  <Seletor
                    valor={selecionado}
                    onChange={setSelecionado}
                    vazio="Escolha um produto"
                    opcoes={catalogo.map((p) => ({
                      id: p.id,
                      nome: `${p.codigo} · ${p.nome}`,
                    }))}
                  />
                </Campo>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!selecionado}
                  onClick={adicionar}
                >
                  Adicionar produto
                </Button>
              </div>
              {itens.map((item) => (
                <fieldset
                  key={item.chave}
                  className="grid gap-2 rounded-md border p-3"
                >
                  <legend className="px-1 font-medium">{item.nome}</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {item.temGrade && (
                      <Campo texto="Cor e tamanho">
                        <Seletor
                          valor={item.variacao ?? 0}
                          onChange={(id) =>
                            atualizarItem(item.chave, { variacao: id || null })
                          }
                          vazio="Selecione a variação"
                          opcoes={item.grade.map((g) => ({
                            id: g.id,
                            nome: [g.cor, g.tamanho]
                              .filter(Boolean)
                              .join(" · "),
                          }))}
                        />
                      </Campo>
                    )}
                    <Campo texto="Quantidade">
                      <Input
                        inputMode="decimal"
                        placeholder="Ex.: 1"
                        value={item.quantidade}
                        onChange={(e) =>
                          atualizarItem(item.chave, {
                            quantidade: e.target.value,
                          })
                        }
                      />
                    </Campo>
                    <Campo texto="Preço unitário (R$)">
                      <Input
                        inputMode="decimal"
                        placeholder="0,00"
                        value={item.preco}
                        onChange={(e) =>
                          atualizarItem(item.chave, { preco: e.target.value })
                        }
                      />
                    </Campo>
                  </div>
                  <EstoqueItem
                    key={`${item.chave}:${local}:${item.variacao}`}
                    item={item}
                    local={local}
                    consultar={consultar}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    className="justify-self-start"
                    onClick={() =>
                      setItens((v) => v.filter((i) => i.chave !== item.chave))
                    }
                  >
                    Remover produto
                  </Button>
                </fieldset>
              ))}
            </section>
            <section className="grid gap-2" aria-label="Resumo">
              <h3 className="font-semibold">Resumo</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                <Campo texto="Desconto (R$)">
                  <Input
                    inputMode="decimal"
                    placeholder="0,00"
                    value={desconto}
                    onChange={(e) => setDesconto(e.target.value)}
                  />
                </Campo>
                <Campo texto="Frete (R$)">
                  <Input
                    inputMode="decimal"
                    placeholder="0,00"
                    value={frete}
                    onChange={(e) => setFrete(e.target.value)}
                  />
                </Campo>
                <Campo texto="Acréscimo (R$)">
                  <Input
                    inputMode="decimal"
                    placeholder="0,00"
                    value={acrescimo}
                    onChange={(e) => setAcrescimo(e.target.value)}
                  />
                </Campo>
              </div>
              <p>Subtotal {moeda(subtotal)}</p>
              <strong className="text-lg">Total a pagar {moeda(total)}</strong>
            </section>
            <section className="grid gap-2" aria-label="Pagamento">
              <h3 className="font-semibold">Pagamento</h3>
              {erroFinanceiro ? (
                <p role="alert">
                  Para concluir a venda, solicite acesso ao financeiro.{" "}
                  {erroFinanceiro}
                </p>
              ) : (
                <>
                  <Campo texto="Categoria da venda">
                    <Seletor
                      valor={categoria}
                      onChange={setCategoria}
                      opcoes={opcoes.categorias}
                      vazio="Selecione a categoria"
                    />
                  </Campo>
                  {pagamentos.map((p, index) => (
                    <fieldset
                      key={p.chave}
                      className="grid gap-2 rounded-md border p-3"
                    >
                      <legend className="px-1 font-medium">
                        Pagamento {index + 1}
                      </legend>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Campo texto="Forma">
                          <select
                            className={campoSelecao}
                            value={p.forma}
                            onChange={(e) =>
                              atualizarPagamento(p.chave, {
                                forma: e.target.value,
                              })
                            }
                          >
                            <option value="">Selecione</option>
                            {opcoes.formas.map((f) => (
                              <option key={f} value={f}>
                                {formasLegiveis[f] ?? f}
                              </option>
                            ))}
                          </select>
                        </Campo>
                        <Campo texto="Conta ou caixa">
                          <Seletor
                            valor={p.conta}
                            onChange={(id) =>
                              atualizarPagamento(p.chave, { conta: id })
                            }
                            opcoes={opcoes.contas}
                            vazio="Selecione a conta"
                          />
                        </Campo>
                        <Campo texto="Valor efetivamente recebido (R$)">
                          <Input
                            inputMode="decimal"
                            placeholder="0,00"
                            value={p.valor}
                            onChange={(e) =>
                              atualizarPagamento(p.chave, {
                                valor: e.target.value,
                              })
                            }
                          />
                        </Campo>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        className="justify-self-start"
                        onClick={() =>
                          setPagamentos((v) =>
                            v.filter((i) => i.chave !== p.chave),
                          )
                        }
                      >
                        Remover pagamento
                      </Button>
                    </fieldset>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-self-start"
                    disabled={pagamentos.length >= 12}
                    onClick={() =>
                      setPagamentos((v) => [
                        ...v,
                        {
                          chave: crypto.randomUUID(),
                          conta: 0,
                          forma: "",
                          valor: "",
                        },
                      ])
                    }
                  >
                    Adicionar pagamento
                  </Button>
                  <p aria-live="polite">
                    Recebido {moeda(recebido)} ·{" "}
                    <strong>
                      Valor restante{" "}
                      {moeda(restante > BigInt(0) ? restante : BigInt(0))}
                    </strong>
                    {restante < BigInt(0) && (
                      <span className="text-destructive">
                        {" "}
                        · Valor acima do total: {moeda(-restante)}. Ajuste o
                        valor recebido.
                      </span>
                    )}
                  </p>
                  {restante > BigInt(0) && (
                    <>
                      <Campo texto="Condição para o valor restante">
                        <Seletor
                          valor={condicao}
                          onChange={selecionarPrazo}
                          opcoes={opcoes.condicoes}
                          vazio="Selecione se a venda for a prazo"
                        />
                      </Campo>
                      {!cliente && condicao > 0 && (
                        <p>Selecione um cliente para vender a prazo.</p>
                      )}
                      {vencimentos.map((v, i) => (
                        <Campo key={i} texto={`Vencimento ${i + 1}`}>
                          <Input
                            type="date"
                            min={opcoes.hoje}
                            value={v}
                            onChange={(e) =>
                              setVencimentos((lista) =>
                                lista.map((dia, n) =>
                                  n === i ? e.target.value : dia,
                                ),
                              )
                            }
                          />
                        </Campo>
                      ))}
                    </>
                  )}
                </>
              )}
            </section>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!!erroFinanceiro}>
                {ocupado
                  ? "Aguarde…"
                  : restante > BigInt(0) && condicao > 0
                    ? "Confirmar venda e gerar parcelas"
                    : "Confirmar venda e registrar pagamento"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => gravar(false)}
              >
                Salvar rascunho
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAberto(false)}
              >
                Voltar
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      <section className="grid gap-2" aria-label="Vendas recentes">
        <h2 className="font-semibold">Vendas recentes</h2>
        {opcoes && !vendas.length && (
          <p>Nenhuma venda registrada nesta empresa.</p>
        )}
        {vendas.map((v) => (
          <article
            key={v.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
          >
            <div>
              <strong>{v.numero}</strong>
              <p className="text-sm">
                {v.cliente ?? "Consumidor final"} · {rotulo(v.status)} ·{" "}
                {rotulo(v.statusFinanceiro)} · {moeda(v.total)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {v.idPedido ? (
                <Link className="text-sm underline" href="/vendas/pedidos">
                  Abrir pedidos comerciais
                </Link>
              ) : v.status === "RASCUNHO" ? (
                <>
                  <Button
                    variant="outline"
                    disabled={ocupado || !!tentativa || aberto || !opcoes}
                    onClick={() => abrir(v)}
                  >
                    Editar rascunho
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={ocupado || !!tentativa || aberto}
                    onClick={() => excluir(v)}
                  >
                    Excluir rascunho
                  </Button>
                </>
              ) : (
                <Link
                  className="text-sm underline"
                  href={`/vendas/pedidos/cancelamentos?venda=${v.id}`}
                >
                  Solicitar ou acompanhar cancelamento
                </Link>
              )}
            </div>
          </article>
        ))}
      </section>
    </div>
  )
}
