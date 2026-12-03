-- Ciência do Depósito numa conversa de agendamento: a mensagem do fornecedor que não precisa de resposta
-- deixa de constar como "aguardando resposta" (até o fornecedor escrever de novo).
alter table agendamentos add column if not exists ciente_em timestamptz;
alter table agendamentos add column if not exists ciente_por text;
