# Vendas da Loja

Em `/vendas`, o operador cria um rascunho e revisa o cliente, os produtos, o local de saída e o pagamento. O rascunho não altera estoque nem gera cobranças. As vendas de pedidos comerciais continuam no fluxo de pedidos.

- `POST /api/vendas` aceita `Idempotency-Key` para recuperar um rascunho. `PATCH /api/vendas/{id}` aceita o valor de `versao` como `If-Match`. Mudanças de situação são feitas pelos fluxos de confirmação e cancelamento. Em resposta perdida, encerre a tentativa pelo botão de conferência. O servidor devolve o resultado gravado ou reserva a chave para impedir uma gravação atrasada.
- `GET /api/vendas/opcoes` lista produtos e clientes ativos, além dos locais da empresa. A opção `financeiro=1` exige consulta financeira e inclui contas, categorias de receita e condições de crédito ativas sem desconto percentual.
- `GET /api/vendas/disponibilidade?produto=…&local=…&variacao=…` consulta a posição e separa quantidade física, reservada e disponível.
- `POST /api/vendas/{id}/confirmar` exige `Idempotency-Key`, versão, local, categoria, pagamentos e, se houver saldo, uma condição de crédito com vencimentos. O servidor valida quantidades e calcula o total. O valor acima do total é recusado, pois ainda não há regra oficial de troco.
- O estoque, Kardex, títulos, pagamentos, extrato, histórico e auditoria são atualizados na mesma transação da confirmação. O valor pago na hora gera um título quitado e o valor restante é dividido nas parcelas a prazo. O operador precisa de edição em VENDAS, leitura e edição em ESTOQUE e criação em FINANCEIRO. Registrar pagamentos requer edição em FINANCEIRO.

Em `/vendas/pedidos/cancelamentos?venda={id}`, consulte a prévia e solicite o cancelamento integral ou parcial. O prazo de sete dias é calculado a partir da conclusão registrada no fuso operacional. A etapa financeira reduz primeiro o saldo a cobrar. Um reembolso credita a obrigação separadamente e registra o valor efetivamente devolvido em uma conta ativa da empresa, vinculada ao pagamento original. A entrada de estoque exige conferência física. Itens avariados ficam pendentes até a destinação. Vendas antigas com origem não comprovada ficam em intervenção.

A migration `20261203000000_cancelamento_vendas_loja` acrescenta o vínculo da solicitação com a venda, o vínculo das devoluções com a solicitação avulsa e a referência de reembolso ao pagamento. O responsável pelo banco deve aplicar o SQL aprovado antes da implantação. Não é necessário alterar os registros anteriores.
