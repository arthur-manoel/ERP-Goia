"use client"

import { useEffect, useRef, useState } from "react"
import { XIcon } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useAutenticacao } from "@/features/autenticacao/provedor-autenticacao"
import { recursoValido } from "@/lib/permissoes"
import { PermissoesDesatualizadas, substituirRecursos } from "../api"
import { RECURSOS_PERMISSAO, rotulosRecursos } from "../recursos"
import type { SetorApi } from "../tipos"

/** Permissões do setor (`permissoes_setor`). Só administradores chegam aqui; o servidor revalida. */
export function DialogoRecursos({
  setor,
  idEmpresa,
  onClose,
  onSaved,
}: {
  setor: SetorApi
  idEmpresa: number
  onClose: () => void
  onSaved: () => void
}) {
  const { requisitar } = useAutenticacao()
  const [selecionados, setSelecionados] = useState(
    () => new Set<string>(setor.recursos),
  )
  const [pendente, setPendente] = useState(false)
  const [desatualizado, setDesatualizado] = useState(false)
  const [erro, setErro] = useState("")
  const alerta = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (erro && !pendente) alerta.current?.focus()
  }, [erro, pendente])

  function alternar(recurso: string, marcado: boolean) {
    setSelecionados((atual) => {
      const proximo = new Set(atual)
      if (marcado) proximo.add(recurso)
      else proximo.delete(recurso)
      return proximo
    })
  }

  async function salvar() {
    if (pendente || desatualizado) return
    setPendente(true)
    setErro("")
    try {
      await substituirRecursos(
        requisitar,
        idEmpresa,
        setor,
        RECURSOS_PERMISSAO.filter((r) => selecionados.has(r)),
      )
      toast.success("Permissões do setor atualizadas.")
      onSaved()
      onClose()
    } catch (causa) {
      if (causa instanceof PermissoesDesatualizadas) setDesatualizado(true)
      setErro(causa instanceof Error ? causa.message : "Tente novamente.")
    } finally {
      setPendente(false)
    }
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !pendente && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="pr-8 wrap-anywhere">
            Permissões de {setor.nome}
          </DialogTitle>
          <DialogDescription>
            Ao salvar, todas as sessões de quem mudar ou perder o perfil de
            acesso serão encerradas imediatamente. Renomear o setor não altera
            permissões.
            {setor.recursos.some((r) => !recursoValido(r)) &&
              " Ao salvar, permissões antigas que não aparecem nesta lista serão removidas."}
          </DialogDescription>
        </DialogHeader>
        <fieldset
          disabled={pendente || desatualizado}
          className="grid min-w-0 grid-cols-2 gap-3"
        >
          {RECURSOS_PERMISSAO.map((recurso) => (
            <label
              key={recurso}
              className="flex min-w-0 items-center gap-2 text-sm wrap-anywhere"
            >
              <Checkbox
                disabled={pendente || desatualizado}
                className="border-muted-foreground focus-visible:ring-foreground"
                checked={selecionados.has(recurso)}
                onCheckedChange={(marcado) =>
                  alternar(recurso, marcado === true)
                }
              />
              {rotulosRecursos[recurso]}
            </label>
          ))}
        </fieldset>
        {erro && (
          <Alert
            ref={alerta}
            tabIndex={-1}
            className="border-destructive focus-visible:ring-2 focus-visible:ring-foreground"
            role="alert"
          >
            <AlertDescription className="text-foreground">
              <strong>Não foi possível confirmar as permissões.</strong> {erro}
            </AlertDescription>
          </Alert>
        )}
        <span role="status" className="sr-only">
          {pendente ? "Aguardando confirmação das permissões." : ""}
        </span>
        <DialogFooter>
          <Button
            className="focus-visible:ring-foreground"
            variant="outline"
            onClick={onClose}
            disabled={pendente}
          >
            {desatualizado ? "Fechar" : "Cancelar"}
          </Button>
          <Button
            className="focus-visible:ring-foreground"
            onClick={() => void salvar()}
            disabled={pendente || desatualizado}
          >
            {pendente ? "Salvando…" : "Salvar permissões"}
          </Button>
        </DialogFooter>
        <DialogClose
          disabled={pendente}
          render={
            <Button
              variant="ghost"
              className="absolute top-2 right-2 focus-visible:ring-foreground"
              size="icon-sm"
            />
          }
        >
          <XIcon />
          <span className="sr-only">Fechar janela</span>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
