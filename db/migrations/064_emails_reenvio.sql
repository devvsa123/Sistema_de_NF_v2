-- Reenvio de avisos não entregues (sem e-mail cadastrado ou erro): guarda os dados do aviso para montar o mesmo e-mail depois
alter table emails_enviados add column if not exists dados jsonb;
alter table emails_enviados add column if not exists reenviado_em timestamptz;
alter table emails_enviados add column if not exists reenviado_por text;
create index if not exists emails_enviados_pendentes on emails_enviados (empresa_cnpj, criado_em desc)
  where situacao in ('sem_destinatario', 'erro') and reenviado_em is null;
