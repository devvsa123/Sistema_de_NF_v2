-- Pendências do pacote final dispensadas pelo administrador geral (ex.: assinatura feita fora do sistema, pelo gov.br,
-- que o sistema não reconhece no campo do certificado). A dispensa vale para o texto exato da pendência: se o documento
-- mudar, a pendência nova volta a aparecer.
create table if not exists pacote_dispensas (
  id        serial primary key,
  nota_id   integer not null references notas(id) on delete cascade,
  texto     text not null,
  motivo    text not null,
  por       text not null,
  em        timestamptz not null default now(),
  unique (nota_id, texto)
);
