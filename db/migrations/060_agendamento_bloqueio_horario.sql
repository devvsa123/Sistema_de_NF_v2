-- Bloqueio de um horário (janela) numa data específica, sem bloquear o dia todo (ex.: sexta sem a tarde).
-- As entregas já marcadas no horário continuam; ninguém novo agenda nele.
create table if not exists agendamento_bloqueios_janela (
  data       date not null,
  janela_id  integer not null references agendamento_janelas(id) on delete cascade,
  motivo     text not null,
  criado_por text not null,
  criado_em  timestamptz not null default now(),
  primary key (data, janela_id)
);
