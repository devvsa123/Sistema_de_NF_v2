-- Arquivos do agendamento apagados do armazenamento (os dados e o histórico continuam)
alter table agendamento_arquivos add column if not exists excluido_em timestamptz;
