-- Agendamento de entrega dos fornecedores (substitui o Google Forms + planilha)

-- quem analisa e confirma os agendamentos (além do administrador geral e do Pré-Recebimento)
alter table usuarios add column if not exists analisa_agendamento boolean not null default false;
alter table usuarios add column if not exists email text;
alter table usuarios add column if not exists telefone text;

-- 1) cadastro do fornecedor feito por ele mesmo: chega pré-preenchido para o administrador de usuários aprovar
create table if not exists solicitacoes_cadastro (
  id            serial primary key,
  cnpj          text not null,
  razao_social  text not null,
  responsavel   text not null,
  email         text not null,
  telefone      text,
  senha_hash    text not null,
  status        text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada')),
  motivo        text,
  criado_em     timestamptz not null default now(),
  decidido_em   timestamptz,
  decidido_por  text,
  usuario_id    integer references usuarios(id) on delete set null
);
create index if not exists solicitacoes_pendentes on solicitacoes_cadastro (cnpj) where status = 'pendente';

-- 2) janelas de recebimento (dia da semana + horário + quantas entregas cabem) e dias sem recebimento
create table if not exists agendamento_janelas (
  id          serial primary key,
  dia_semana  integer not null check (dia_semana between 0 and 6), -- 0 = domingo
  inicio      time not null,
  fim         time not null,
  capacidade  integer not null default 2 check (capacidade >= 0),
  ativo       boolean not null default true
);
insert into agendamento_janelas (dia_semana, inicio, fim, capacidade)
select d, h.inicio, h.fim, h.cap
from generate_series(1, 5) d, (values ('08:00'::time, '11:00'::time, 3), ('13:00'::time, '15:00'::time, 2)) as h(inicio, fim, cap)
where not exists (select 1 from agendamento_janelas);

create table if not exists agendamento_bloqueios (
  data    date primary key,
  motivo  text not null
);

insert into config (chave, valor) values ('agendamento_antecedencia_dias', '2') on conflict (chave) do nothing;
insert into config (chave, valor) values ('agendamento_horizonte_dias', '45') on conflict (chave) do nothing;
insert into config (chave, valor) values ('agendamento_laudo_meses', '6') on conflict (chave) do nothing;

-- 3) o agendamento: os dados da NF (lidos do PDF), os arquivos e a janela
create table if not exists agendamentos (
  id               serial primary key,
  codigo           text not null unique,             -- código único de entrega (apresentado na portaria)
  empresa_cnpj     text not null references empresas(cnpj),
  empresa_nome     text not null,
  criado_por       integer references usuarios(id) on delete set null,
  -- rascunho: o fornecedor enviou a NF e ainda está preenchendo; solicitado: aguarda a conferência prévia;
  -- ajustes: o Depósito pediu correções; confirmado: data marcada; recebido: chegou e entrou no Pré-Recebimento
  status           text not null default 'rascunho'
                   check (status in ('rascunho', 'solicitado', 'ajustes', 'confirmado', 'recebido', 'recusado', 'cancelado', 'nao_compareceu')),
  -- NF (lida do PDF da DANFE)
  chave            text,
  numero_nf        text not null,
  serie            text,
  valor            numeric(14, 2),
  data_emissao     date,
  oc               text,
  processo         text,
  primeira_entrega boolean not null default false,
  dados            jsonb,
  itens            jsonb,
  -- laudo laboratorial
  laudo_emissao    date,
  -- logística
  volumes          integer,
  peso_kg          numeric(12, 2),
  veiculo          text,
  contato_nome     text,
  contato_email    text,
  contato_telefone text,
  obs              text,
  -- janela pedida/confirmada
  data             date,
  janela_id        integer references agendamento_janelas(id) on delete set null,
  inicio           time,
  fim              time,
  -- conferência prévia
  nf_ok            boolean,
  laudo_ok         boolean,
  etiquetas_ok     boolean,
  motivo           text,                               -- ajustes pedidos / motivo da recusa
  analisado_em     timestamptz,
  analisado_por    text,
  -- chegada
  nota_id          integer references notas(id) on delete set null,
  recebido_em      timestamptz,
  recebido_por     text,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists agendamentos_data on agendamentos (data) where status in ('solicitado', 'ajustes', 'confirmado');
create index if not exists agendamentos_empresa on agendamentos (empresa_cnpj, criado_em desc);
create unique index if not exists agendamentos_chave_ativa on agendamentos (chave) where chave is not null and status in ('rascunho', 'solicitado', 'ajustes', 'confirmado');

create table if not exists agendamento_arquivos (
  id              serial primary key,
  agendamento_id  integer not null references agendamentos(id) on delete cascade,
  tipo            text not null check (tipo in ('nf', 'laudo', 'etiquetas')),
  nome            text not null,
  mime            text not null,
  tamanho         integer not null,
  sha256          text not null,
  armazenamento   text not null,
  chave           text,
  conteudo        bytea,
  enviado_por     text,
  criado_em       timestamptz not null default now(),
  substituido_em  timestamptz
);
create index if not exists agendamento_arquivos_ag on agendamento_arquivos (agendamento_id) where substituido_em is null;

create table if not exists agendamento_eventos (
  id              serial primary key,
  agendamento_id  integer not null references agendamentos(id) on delete cascade,
  usuario_nome    text,
  fornecedor      boolean not null default false,
  texto           text not null,
  criado_em       timestamptz not null default now()
);
create index if not exists agendamento_eventos_ag on agendamento_eventos (agendamento_id, criado_em);

-- etiquetas do padrão GS1 enviadas no agendamento: vão para os documentos da NF na chegada (não obrigatórias no trâmite)
insert into tipos_documento (nome, exige_assinatura, ordem)
select 'Etiquetas (GS1)', false, 11 where not exists (select 1 from tipos_documento where nome = 'Etiquetas (GS1)');
