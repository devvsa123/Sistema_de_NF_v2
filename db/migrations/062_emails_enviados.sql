-- E-mails automáticos aos fornecedores (pela conta Gmail da ferramenta): registro de cada envio, para conferência e para
-- não repetir avisos de mensagens em sequência
create table if not exists emails_enviados (
  id              serial primary key,
  tipo            text not null,
  agendamento_id  integer references agendamentos(id) on delete set null,
  empresa_cnpj    text,
  para            text not null default '',
  assunto         text not null,
  situacao        text not null check (situacao in ('enviado', 'erro', 'sem_destinatario', 'desativado')),
  erro            text,
  criado_em       timestamptz not null default now()
);
create index if not exists emails_enviados_ag on emails_enviados (agendamento_id, tipo, criado_em desc);
create index if not exists emails_enviados_em on emails_enviados (criado_em desc);
