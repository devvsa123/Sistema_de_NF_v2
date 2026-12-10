-- Verificador das etiquetas GS1: resultado da conferência automática do PDF de etiquetas (códigos lidos, problemas e avisos)
alter table agendamento_arquivos add column if not exists verificacao jsonb;
create index if not exists agendamento_arquivos_sscc on agendamento_arquivos using gin ((verificacao -> 'etiquetas'))
  where tipo = 'etiquetas' and substituido_em is null;
