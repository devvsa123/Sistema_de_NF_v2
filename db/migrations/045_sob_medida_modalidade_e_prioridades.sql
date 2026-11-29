-- 1) NF sob medida: o Controle escolhe a modalidade do certificado.
--    tramitar: o certificado passa por Estocagem → Perícia → Fiel de Suprimentos → Gestor
--    assinado: o certificado já veio assinado; só faltam Fiel de Suprimentos (Controle) e Gestor
alter table notas add column if not exists sm_modalidade text check (sm_modalidade in ('tramitar', 'assinado'));

-- 2) Prioridades do administrador: o que falta numa NF (documento ou assinatura) e quem resolve.
--    A NF continua na etapa atual; o pedido aparece no topo da fila do setor responsável até ser resolvido.
create table if not exists prioridades (
  id                 serial primary key,
  nota_id            integer not null references notas(id) on delete cascade,
  tipo               text not null check (tipo in ('documento', 'assinatura')),
  etapa_id           integer not null references etapas(id),
  tipo_documento_id  integer references tipos_documento(id),
  campo              text,                 -- campo de assinatura do PDF (quando há)
  rotulo             text not null,        -- o que fazer, para mostrar na fila
  assinaturas_antes  integer not null default 0,
  observacao         text,
  criado_por         integer references usuarios(id) on delete set null,
  criado_por_nome    text,
  criado_em          timestamptz not null default now(),
  resolvido_em       timestamptz,
  resolvido_como     text                  -- 'feito' (automático) ou 'cancelado'
);
create index if not exists prioridades_abertas on prioridades (etapa_id) where resolvido_em is null;
create index if not exists prioridades_nota on prioridades (nota_id);

-- NF sob medida que já estavam em trâmite seguem como antes (certificado tramitando); o Controle pode alterar.
update notas set sm_modalidade = 'tramitar' where sob_medida and sm_modalidade is null and status = 'em_tramite';
