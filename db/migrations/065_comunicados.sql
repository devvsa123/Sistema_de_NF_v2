-- Mensagens do Depósito às empresas (caráter informativo, ligadas ou não a uma NF).
-- Só o Depósito abre a conversa; a empresa responde uma vez a cada mensagem do Depósito; o Depósito encerra (fica arquivada).
create table if not exists comunicados (
  id                 serial primary key,
  empresa_cnpj       text not null,
  empresa_nome       text not null,
  nota_id            integer references notas(id) on delete set null,
  numero_nf          text,
  assunto            text not null,
  criado_por         text not null,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  encerrado_em       timestamptz,
  encerrado_por      text,
  lido_empresa_em    timestamptz,
  lido_deposito_em   timestamptz
);
create index if not exists comunicados_empresa on comunicados (empresa_cnpj, atualizado_em desc);
create index if not exists comunicados_abertos on comunicados (atualizado_em desc) where encerrado_em is null;

create table if not exists comunicado_mensagens (
  id             serial primary key,
  comunicado_id  integer not null references comunicados(id) on delete cascade,
  fornecedor     boolean not null,
  autor_nome     text not null,
  texto          text not null,
  criado_em      timestamptz not null default now()
);
create index if not exists comunicado_mensagens_conversa on comunicado_mensagens (comunicado_id, criado_em);
