import type { Metadata } from "next"
import { Documento } from "@/features/privacidade/documento"

export const metadata: Metadata = {
  title: "Aviso de privacidade",
  robots: { index: false },
}

export default function Privacidade() {
  return (
    <Documento
      titulo="Aviso de privacidade"
      descricao="Informações para clientes, pessoas que recebem entregas, contatos de fornecedores e quem trabalha com o ERP Goia."
    >
      <section>
        <h2>Como pedir ajuda ou exercer seus direitos</h2>
        <p>
          Procure a empresa que fez seu cadastro, venda ou entrega. Peça a
          identificação da empresa e o canal de privacidade no atendimento,
          mesmo sem comprovante. Se trabalha com o sistema, procure a
          administração da empresa. Você pode fazer o pedido sem entrar no ERP.
          Peça uma confirmação do atendimento.
        </p>
        <p>
          Informe o que deseja e como podemos responder. A empresa pode
          confirmar sua identidade antes de mostrar ou alterar dados. Nunca
          envie senhas. Evite enviar documentos completos sem orientação.
        </p>
        <p>
          Você pode pedir confirmação de uso, acesso, correção, informações
          sobre compartilhamento e, quando aplicável, portabilidade,
          anonimização, bloqueio ou exclusão. Pode questionar o uso dos dados,
          pedir revisão de decisões automatizadas, saber se pode recusar o
          consentimento e com que consequências, ou revogá-lo. Também pode
          recorrer à Agência Nacional de Proteção de Dados (ANPD) e aos órgãos
          de defesa do consumidor.
        </p>
      </section>
      <section>
        <h2>Dados usados no atendimento</h2>
        <p>
          Funcionários registram informações que você, o cliente ou sua
          organização fornecem. Clientes não precisam criar uma conta. Nome,
          documento fiscal quando necessário, telefone, e-mail e endereço ajudam
          a identificar o cliente, emitir documentos, combinar entregas e entrar
          em contato.
        </p>
        <p>
          O pedido pode guardar o nome do destinatário, telefone e endereço de
          entrega. Para confirmar a entrega e permitir o fechamento do pedido, a
          empresa registra o nome de quem recebeu os produtos, inclusive quando
          outra pessoa recebe em nome do cliente.
        </p>
        <p>
          Itens, valores, condições de pagamento, limites de crédito, pagamentos
          e devoluções fazem parte do cadastro ou do histórico da operação. Os
          dados profissionais e fiscais dos fornecedores e de seus contatos
          servem para compras, entregas e pagamentos.
        </p>
      </section>
      <section>
        <h2>Funcionários e manutenção</h2>
        <p>
          A empresa cadastra nome, e-mail, cargo, setor, vínculos e permissões.
          O sistema usa uma representação protegida da senha, dados de sessão e
          registros de operações com autor e horário para controlar acessos,
          investigar erros e conferir alterações.
        </p>
        <p>
          Para conferir mudanças em cargos e empresas, a auditoria pode guardar
          informações do navegador e, quando a conexão passa por um servidor
          intermediário configurado como confiável, o endereço IP. Em cargos,
          também pode registrar o identificador da requisição. O sistema usa
          dados de conexão para limitar o volume de requisições.
        </p>
        <p>
          Se você usa uma conta em mais de uma empresa, as empresas vinculadas
          usam o mesmo nome e e-mail para identificar você e administrar seu
          acesso.
        </p>
      </section>
      <section>
        <h2>Responsabilidade, acesso e conservação</h2>
        <p>
          Cada empresa define como usa os dados sob sua responsabilidade.
          Conforme a operação, pode ser necessário cumprir um contrato, uma
          obrigação legal ou exercer direitos. Solicite à empresa a
          identificação do responsável, a justificativa de cada uso, os prazos e
          os destinatários aplicáveis ao seu caso.
        </p>
        <p>
          Equipes autorizadas, manutenção e fornecedores de hospedagem e banco
          podem ter acesso conforme suas funções. Registros podem integrar
          relatórios e cópias de segurança ou ser fornecidos a autoridades
          quando exigido por lei.
        </p>
        <p>
          A necessidade de guarda depende da finalidade e das obrigações
          aplicáveis. Uma solicitação de exclusão pode ter limites, por exemplo
          quando há documentos fiscais ou pagamentos que precisam ser
          conservados. Inativar um cadastro mantém seu histórico. Corrigir o
          cadastro não substitui os dados guardados em pedidos anteriores.
          Registros de auditoria podem preservar os valores antes da correção.
        </p>
      </section>
      <section>
        <h2>Cookies e dados no navegador</h2>
        <p>
          O token de acesso do funcionário fica na memória do navegador e vale
          por até 15 minutos. Um cookie protegido permite renovar a sessão por
          até sete dias a cada renovação. Sair com sucesso encerra essa sessão.
        </p>
        <p>
          A aba pode guardar a empresa escolhida e operações pendentes para
          evitar repetições. Mesmo depois de sair, valores, observações e o nome
          de quem recebeu uma entrega podem permanecer na aba até a resolução da
          pendência ou o fim da sessão da aba. Confira os envios antes de sair e
          feche as abas ao terminar.
        </p>
        <p>
          A preferência de menu dura até sete dias e o tema fica no dispositivo
          até ser alterado ou apagado.
        </p>
        <p>
          Estas páginas não usam publicidade nem medição de audiência. Bloquear
          cookies pode impedir a renovação da sessão. Sem armazenamento, pode
          ser necessário escolher a empresa novamente.
        </p>
      </section>
    </Documento>
  )
}
