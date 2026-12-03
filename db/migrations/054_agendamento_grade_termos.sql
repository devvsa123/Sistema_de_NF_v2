-- Grade de recebimento: a capacidade passa a contar FORNECEDORES distintos por janela (cada fornecedor entrega
-- quantas NF quiser na sua vaga). Limite inicial: 3 fornecedores por dia, 2 de manhã e 1 à tarde.
update agendamento_janelas set capacidade = case when inicio < time '12:00' then 2 else 1 end where ativo;

-- Declarações do fornecedor (termos de consentimento) e entrega sem exigência de laudo laboratorial.
alter table agendamentos add column if not exists sem_laudo boolean not null default false;
alter table agendamentos add column if not exists termos jsonb;
