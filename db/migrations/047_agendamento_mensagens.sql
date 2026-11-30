-- Conversa entre o fornecedor e o Depósito dentro do agendamento (o contato fica registrado no sistema, sem telefone)
alter table agendamento_eventos add column if not exists mensagem boolean not null default false;
create index if not exists agendamento_mensagens on agendamento_eventos (agendamento_id, criado_em desc) where mensagem;
