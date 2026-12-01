-- Agendamento pelo XML da NF-e (recomendado): o XML fica guardado e a DANFE em PDF é gerada a partir dele
alter table agendamento_arquivos drop constraint if exists agendamento_arquivos_tipo_check;
alter table agendamento_arquivos add constraint agendamento_arquivos_tipo_check check (tipo in ('nf', 'xml', 'laudo', 'etiquetas'));
alter table agendamentos add column if not exists origem text not null default 'pdf' check (origem in ('pdf', 'xml'));
