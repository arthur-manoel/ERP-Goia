import type { Metadata } from "next"
import { Documento } from "@/features/privacidade/documento"

export const metadata: Metadata = {
  title: "Termos de uso dos funcionários",
  robots: { index: false },
}

export default function Termos() {
  return (
    <Documento
      titulo="Termos de uso dos funcionários"
      descricao="Orientações para quem opera ou presta manutenção no ERP Goia, inclusive com uma conta já existente."
    >
      <section>
        <h2>Use somente sua conta</h2>
        <p>
          Guarde sua senha em segredo. Confira a empresa selecionada antes de
          consultar, registrar ou exportar dados. Se faltar acesso, peça à
          administração da empresa apenas as permissões necessárias para a
          tarefa. Não use a conta de um colega.
        </p>
      </section>
      <section>
        <h2>Proteja os dados de quem você atende</h2>
        <p>
          Explique a finalidade do cadastro e ofereça o aviso de privacidade.
          Registre somente o necessário. Evite informações pessoais em campos
          livres. Confirme a identidade e a autorização antes de compartilhar
          informações. Encaminhe pedidos sobre dados ao responsável da empresa.
        </p>
        <p>
          Guarde relatórios e cópias apenas em locais autorizados. Não envie
          dados reais, credenciais ou capturas de cadastros em chamados,
          conversas abertas ou ambientes de teste.
        </p>
      </section>
      <section>
        <h2>Confira as operações</h2>
        <p>
          Alterações podem ficar registradas com empresa, autor, data e
          histórico para conferência. Se faltar confirmação, consulte o
          resultado antes de repetir a operação. Use os procedimentos de
          correção da empresa e preserve os registros originais.
        </p>
      </section>
      <section>
        <h2>Ao sair ou pedir suporte</h2>
        <p>
          Bloqueie o dispositivo quando se afastar. Confira envios pendentes,
          use Sair, aguarde a confirmação e feche as abas ao terminar. Se a
          saída falhar, tente novamente. Se o problema persistir, proteja o
          dispositivo e avise a administração imediatamente. Faça o mesmo se
          notar acesso indevido, perda de dados ou envio à pessoa errada.
        </p>
        <p>
          A manutenção deve usar contas individuais e atuar somente dentro do
          escopo autorizado. Ao mudar de função, encerrar um atendimento técnico
          ou sair da equipe, comunique a administração para revisar as
          permissões e revogar os acessos que deixaram de ser necessários. O
          dever de sigilo continua após o desligamento.
        </p>
      </section>
      <p>
        A leitura destas orientações não registra aceite nem autoriza usos
        opcionais dos seus dados.
      </p>
    </Documento>
  )
}
