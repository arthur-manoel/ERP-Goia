"use client"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Eye, EyeOff, LoaderCircle, LockKeyhole, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { useAutenticacao } from "../provedor-autenticacao"
import { retornoSeguro } from "../retorno"
import { loginSchema, type DadosLogin } from "../schemas"

export function FormularioLogin({ retorno = "/" }: { retorno?: string }) {
  const router = useRouter()
  const { entrar } = useAutenticacao()
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [erro, setErro] = useState("")
  const form = useForm<DadosLogin>({
    resolver: zodResolver(loginSchema),
    defaultValues: { usuario: "", senha: "" },
  })

  return (
    <form
      method="post"
      noValidate
      onChange={() => setErro("")}
      onSubmitCapture={() => setErro("")}
      onSubmit={form.handleSubmit(async ({ usuario, senha }) => {
        try {
          await entrar(usuario, senha)
          router.replace(retornoSeguro(retorno))
        } catch (causa) {
          setErro(
            causa instanceof Error
              ? causa.message
              : "Não foi possível entrar. Tente novamente.",
          )
          form.resetField("senha")
          setMostrarSenha(false)
          if (document.activeElement === document.body) form.setFocus("senha")
        }
      })}
      className="space-y-6"
    >
      <FieldGroup>
        <Field data-invalid={!!form.formState.errors.usuario}>
          <FieldLabel htmlFor="usuario">E-mail</FieldLabel>
          <InputGroup className="h-11 border-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground focus-within:outline-solid">
            <InputGroupAddon>
              <UserRound />
            </InputGroupAddon>
            <InputGroupInput
              id="usuario"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="email"
              {...form.register("usuario")}
              aria-invalid={!!form.formState.errors.usuario}
              aria-describedby={
                form.formState.errors.usuario ? "usuario-erro" : undefined
              }
            />
          </InputGroup>
          {form.formState.errors.usuario && (
            <FieldError id="usuario-erro">
              {form.formState.errors.usuario.message}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={!!form.formState.errors.senha}>
          <FieldLabel htmlFor="senha">Senha</FieldLabel>
          <InputGroup className="h-11 border-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground focus-within:outline-solid">
            <InputGroupAddon>
              <LockKeyhole />
            </InputGroupAddon>
            <InputGroupInput
              id="senha"
              autoComplete="current-password"
              type={mostrarSenha ? "text" : "password"}
              {...form.register("senha")}
              aria-invalid={!!form.formState.errors.senha}
              aria-describedby={
                form.formState.errors.senha ? "senha-erro" : undefined
              }
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                aria-pressed={mostrarSenha}
                size="icon-sm"
                className="focus-visible:outline-2 focus-visible:outline-foreground focus-visible:outline-solid"
                onClick={() => setMostrarSenha((value) => !value)}
              >
                {mostrarSenha ? <EyeOff /> : <Eye />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {form.formState.errors.senha && (
            <FieldError id="senha-erro">
              {form.formState.errors.senha.message}
            </FieldError>
          )}
        </Field>
      </FieldGroup>
      {erro && (
        <Alert role="alert" className="border-destructive">
          <AlertDescription className="text-foreground">
            {erro}
          </AlertDescription>
        </Alert>
      )}
      <Button
        type="submit"
        className="h-11 w-full transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:outline-solid disabled:opacity-100"
        disabled={form.formState.isSubmitting}
      >
        {form.formState.isSubmitting ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : null}
        {form.formState.isSubmitting ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  )
}
