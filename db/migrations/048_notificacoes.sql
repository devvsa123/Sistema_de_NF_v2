-- Última vez que cada usuário abriu cada agendamento: novidades do outro lado depois disso viram notificação (sino)
create table if not exists agendamento_leituras (
  agendamento_id  integer not null references agendamentos(id) on delete cascade,
  usuario_id      integer not null references usuarios(id) on delete cascade,
  lido_em         timestamptz not null default now(),
  primary key (agendamento_id, usuario_id)
);
