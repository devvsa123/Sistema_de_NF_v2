-- Itens do estoque cadastrados à mão (PI e caixa-padrão CXP): itens com saldo zerado não vêm na planilha do WMS,
-- e sem eles a correlação e a contagem de caixas não funcionam. Valem enquanto a planilha não trouxer o PI com CXP.
create table if not exists estoque_itens_manuais (
  pi            text primary key,
  descricao     text not null,
  cxp           integer not null check (cxp > 0),
  criado_por    text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
