-- Venda de balcão usa o fluxo de cancelamento existente com origem própria.
ALTER TABLE pedido_cancelamento
  MODIFY id_pedido_cliente INT NULL,
  ADD COLUMN id_venda INT NULL,
  ADD CONSTRAINT fk_cancelamento_venda FOREIGN KEY (id_empresa, id_venda)
    REFERENCES venda (id_empresa, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT ck_cancelamento_origem CHECK (
    (id_pedido_cliente IS NOT NULL AND id_venda IS NULL) OR
    (id_pedido_cliente IS NULL AND id_venda IS NOT NULL
      AND id_entrega IS NULL AND id_fechamento_referencia IS NULL)
  );

ALTER TABLE pedido_cancelamento
  DROP CONSTRAINT ck_cancelamento_tipo,
  ADD CONSTRAINT ck_cancelamento_tipo CHECK (
    (tipo = 'VENDA_BALCAO' AND id_venda IS NOT NULL) OR
    (tipo = 'ENTREGA' AND id_pedido_cliente IS NOT NULL AND id_entrega IS NOT NULL) OR
    (tipo IN ('PEDIDO', 'FECHAMENTO') AND id_pedido_cliente IS NOT NULL AND id_entrega IS NULL)
  );

ALTER TABLE pedido_devolucao_linha
  MODIFY id_entrega_estorno INT NULL,
  ADD COLUMN id_cancelamento_venda INT NULL,
  ADD CONSTRAINT fk_devolucao_cancelamento_venda FOREIGN KEY (id_cancelamento_venda, id_empresa)
    REFERENCES pedido_cancelamento (id, id_empresa) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD UNIQUE INDEX uk_devolucao_estorno_movimento (id_entrega_estorno, id_movimento_saida),
  ADD UNIQUE INDEX uk_devolucao_venda_movimento (id_cancelamento_venda, id_movimento_saida),
  ADD CONSTRAINT ck_devolucao_origem CHECK (
    (id_entrega_estorno IS NULL) <> (id_cancelamento_venda IS NULL)
  ),
  DROP INDEX uk_devolucao_movimento_saida;

ALTER TABLE pagamentos_receber ADD UNIQUE INDEX uk_pagamento_original_empresa (id, id_empresa);

ALTER TABLE pedido_reembolso
  ADD COLUMN id_pagamento_original INT NULL,
  ADD CONSTRAINT fk_reembolso_pagamento_original FOREIGN KEY (id_pagamento_original, id_empresa)
    REFERENCES pagamentos_receber (id, id_empresa) ON DELETE RESTRICT ON UPDATE RESTRICT;
