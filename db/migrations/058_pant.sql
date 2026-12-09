-- NF que subsidiam uma PANT (Proposta de Alteração de Norma Técnica): reprovadas pela Perícia e aprovadas pela
-- Técnica e pelo Diretor. A lista do Relatório Mensal é automática; aqui ficam os ajustes feitos à mão:
-- incluir = false tira a NF da lista; incluir = true põe a NF na lista do mês informado.
create table if not exists pant_ajustes (
  nota_id    integer primary key references notas(id) on delete cascade,
  incluir    boolean not null,
  mes        text check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  observacao text,
  por        text not null,
  em         timestamptz not null default now()
);
