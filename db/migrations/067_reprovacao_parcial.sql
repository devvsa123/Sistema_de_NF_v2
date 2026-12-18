-- Reprovação parcial na perícia: o perito aprova ou reprova cada item no parecer. Na reprovação, se só parte dos itens
-- foi reprovada, a NF segue no trâmite como NF PARCIAL (sem esses itens) e os itens reprovados vão para um registro
-- separado da mesma NF, com a situação Reprovada (aguardando retirada).
alter table notas add column if not exists reprovacao_parcial_de integer references notas(id) on delete set null;
alter table notas add column if not exists itens_reprovados jsonb;
alter table notas add column if not exists reprovacao_parcial text;
create index if not exists notas_reprovacao_parcial_de on notas (reprovacao_parcial_de) where reprovacao_parcial_de is not null;
