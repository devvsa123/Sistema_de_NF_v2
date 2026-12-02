-- Entrega da falta: a NF entregue a menor (Parcial) ganha um novo trâmite vinculado, só com as quantidades que faltavam
alter table notas add column if not exists complemento_de integer references notas(id) on delete set null;
create index if not exists notas_complemento on notas (complemento_de) where complemento_de is not null;
