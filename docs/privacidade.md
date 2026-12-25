# Avisos no ERP Goia

A versão 1.0, de 23/12/2026, explica o funcionamento comum às empresas. No login, use **Privacidade** ou **Termos de uso**. Em Clientes, abra o aviso em outra aba e ofereça uma cópia impressa ou o link público `/privacidade`. No atendimento, identifique a empresa da operação e informe seu canal aprovado ao entregar o aviso. Clientes não precisam de senha. Não repasse links internos, parâmetros de busca ou telas de cadastro.

As páginas são estáticas e não consultam a sessão nem o cadastro. Telefone, e-mail e razão social cadastrados para operação não constituem autorização de divulgação. Os termos também ficam disponíveis a contas antigas. Não há aceite obrigatório nem registro de consentimento. As páginas gerais não substituem o aviso específico da empresa.

## Antes da entrega de cada empresa

- Obter aprovação da razão social, CNPJ, canal público sem login, responsável pelo atendimento e, quando aplicável, identificação do encarregado. Não publicar a lista de empresas. Se a empresa exigir ciência, definir versão, público, data inicial, tratamento das contas antigas e evidência mínima antes de ativar a exigência.
- Validar finalidades e bases por operação. Avaliar execução contratual para pedidos e entregas, obrigação legal para documentos fiscais e exercício de direitos para disputas. Para funcionários, justificar separadamente gestão de acesso, registros e suporte. Confirmar a conservação por classe, inclusive cópias e exceções de guarda. Não excluir documentos ou movimentos para atender uma solicitação sem essa avaliação.
- Validar quem decide o tratamento e as instruções da manutenção. Conferir contratos, localização, suboperadores, acessos, retenção e transferências de hospedagem, banco e cópias. Conferir também registros de acesso do provedor e eventual enquadramento no art. 15 do Marco Civil. O histórico do ERP não substitui esses registros.
- Revisar com o responsável e atualizar versão e data a cada mudança. Verificar a [LGPD, arts. 6º, 7º, 9º, 16, 18, 37 e 46](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm), [orientações da ANPD](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados/direito-dos-titulares) e [Marco Civil](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm).

## Registros técnicos

Na criação e alteração de cargos e empresas, a auditoria pode guardar dados do navegador e, em cargos, o identificador da requisição. O IP só integra esses eventos com o respectivo proxy confiável habilitado e endereço válido. Confirmar que o provedor substitui os cabeçalhos de origem antes de habilitar essa opção. O limitador também usa identificadores temporários em memória para controlar o volume de requisições.

## Navegador

| Recurso | Finalidade e duração |
| --- | --- |
| Cookie `refresh_token` | Renovação de sessão em `/api/auth`, HttpOnly, SameSite=Lax, Secure em produção, até 7 dias por rotação. Acesso válido por até 15 minutos na memória. |
| Cookie `sidebar_state` e localStorage `theme` | Menu por 7 dias e tema até alteração ou limpeza. Preferências sem finalidade publicitária. |
| sessionStorage | Empresa por usuário na aba e tentativas pendentes de compras, pedidos, vendas, produção, reservas, estoque, entregas, cancelamentos, lançamentos e recebimentos. Podem conter identificadores, observações, valores e nome de quem recebeu a entrega. A preferência é removida ao sair com sucesso. Pendências podem sobreviver à saída até resolução ou encerramento da sessão da aba. |
| Web Locks e BroadcastChannel | Coordenação de sessão entre abas durante o uso. |

Não se identificaram uso de IndexedDB, tecnologias de publicidade ou medição de audiência na aplicação. A versão não adiciona banner ou rastreadores. Antes de adotar ferramentas opcionais, revisar a necessidade, a escolha por finalidade e a revogação. Conferir scripts injetados pelo provedor no ambiente publicado.

## Verificação

Com o build atual e `AVISOS_TEST_DATABASE_URL` apontando para uma base MySQL local isolada com sufixo `_test`, execute `node --test tests/avisos.integration.test.mjs`. Verifique no navegador a abertura direta sem login, navegação por teclado, impressão, contraste e ausência de chamadas à API nas duas páginas públicas. Volte ao login e confirme o acesso por e-mail e a seleção da empresa. Não há DDL ou configuração de produção nova.
