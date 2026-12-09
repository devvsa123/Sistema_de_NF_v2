-- Reserva de vaga para um fornecedor: o Depósito combina a entrega (ex.: por e-mail) e já deixa a vaga marcada no calendário,
-- aguardando o fornecedor enviar a NF. A reserva ocupa a vaga até o fornecedor agendar no dia (aí conta o agendamento).
-- "exclusivo": o dia inteiro fica só para este fornecedor (os outros não veem vagas no dia).
create table if not exists agendamento_reservas (
  id            serial primary key,
  data          date not null,
  janela_id     integer not null references agendamento_janelas(id),
  empresa_cnpj  text not null,
  empresa_nome  text not null,
  exclusivo     boolean not null default false,
  obs           text,
  criado_por    text not null,
  criado_em     timestamptz not null default now(),
  cancelado_em  timestamptz,
  cancelado_por text
);
create unique index if not exists agendamento_reservas_unica on agendamento_reservas (data, janela_id, empresa_cnpj) where cancelado_em is null;
create index if not exists agendamento_reservas_data on agendamento_reservas (data) where cancelado_em is null;
create index if not exists agendamento_reservas_empresa on agendamento_reservas (empresa_cnpj, data) where cancelado_em is null;
