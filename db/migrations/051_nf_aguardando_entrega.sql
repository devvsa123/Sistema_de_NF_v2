-- NF agendada pelo fornecedor: entra no sistema como "Aguardando entrega", com a previsão de entrega,
-- e passa ao Pré Recebimento quando chega. Não conta nos indicadores do Gerencial nem no Relatório mensal.
alter table notas drop constraint if exists notas_status_check;
alter table notas add constraint notas_status_check check (status in ('aguardando_entrega', 'em_tramite', 'reprovada', 'finalizada', 'retirada', 'arquivada'));
alter table notas add column if not exists previsao_entrega date;

create or replace view notas_nf as select * from notas where categoria = 'nf' and status <> 'aguardando_entrega';
create or replace view eventos_nf as select ev.* from eventos ev join notas n on n.id = ev.nota_id and n.categoria = 'nf' and n.status <> 'aguardando_entrega';
create or replace view permanencias_nf as select p.* from permanencias p join notas n on n.id = p.nota_id and n.categoria = 'nf' and n.status <> 'aguardando_entrega';

-- quem atende os fornecedores (confere agendamentos e responde as conversas): além do administrador geral, só quem tiver a marca
comment on column usuarios.analisa_agendamento is 'Atende fornecedores: confere os agendamentos e responde as conversas';
