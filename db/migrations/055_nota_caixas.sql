-- Total de caixas de cada NF (padrão do estoque ou volumes da NF), guardado para a Minha fila e o Gerencial
-- não recalcularem a correlação com o estoque a cada acesso. Recalculado quando fica antigo (ver lib/caixas.ts).
create table if not exists nota_caixas (
  nota_id      integer primary key references notas(id) on delete cascade,
  n            integer,              -- null: sem caixa-padrão no estoque e sem volumes na NF
  fonte        text,                 -- 'cxp' (padrão do estoque) ou 'nf' (volumes informados na NF)
  parcial      boolean not null default false,
  detalhe      text,
  calculado_em timestamptz not null default now()
);
