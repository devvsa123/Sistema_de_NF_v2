import "server-only";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { podeAnalisarAgendamento } from "./agendamento";
import { avisarComunicado } from "./avisos-email";
import { separarEmails, emailValido } from "./email";
import { soDigitos } from "./format";

/**
 * Mensagens do Depósito às empresas (aba "Mensagens às empresas" do Atendimento), de caráter informativo,
 * ligadas ou não a uma NF. Regras para não virar um canal aberto:
 * - só o Depósito começa a conversa;
 * - a empresa responde uma vez a cada mensagem do Depósito (depois espera a próxima);
 * - o Depósito encerra a conversa, que fica arquivada (só leitura para os dois lados) e pode ser reaberta.
 * Cada mensagem do Depósito vai também por e-mail aos e-mails cadastrados da empresa; a empresa nunca vê quem do Depósito escreveu.
 */

export type Comunicado = {
  id: number; empresa_cnpj: string; empresa_nome: string; nota_id: number | null; numero_nf: string | null; assunto: string;
  criado_por: string; criado_em: Date; atualizado_em: Date; encerrado_em: Date | null; encerrado_por: string | null;
  ultima: string; ultimaDaEmpresa: boolean; ultimaEm: Date; naoLida: boolean;
};
export type MensagemComunicado = { id: number; fornecedor: boolean; autor: string; texto: string; criado_em: Date };

const TAM = 4000;

async function exigirAtendente(u: Usuario) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Só quem atende os fornecedores (marca “Atende fornecedores” no cadastro) envia mensagens às empresas.");
}

/** Empresas com acesso à ferramenta, com os e-mails cadastrados (para escolher o destinatário). */
export async function empresasParaMensagem() {
  const linhas = await sql<{ cnpj: string; nome: string; emails: string | null; usuario_id: number }[]>`
    select e.cnpj, e.nome, string_agg(u.email, ' ') as emails, min(u.id) as usuario_id
    from empresas e join usuarios u on u.empresa_cnpj = e.cnpj and u.papel = 'empresa' and u.ativo
    group by e.cnpj, e.nome order by e.nome`;
  return linhas.map((l) => ({ cnpj: l.cnpj, nome: l.nome, usuarioId: l.usuario_id, emails: [...new Set(separarEmails(l.emails).filter(emailValido))] }));
}

/** NF da empresa (as mais recentes), para ligar a mensagem a uma NF. */
export async function notasDaEmpresa(cnpj: string) {
  return sql<{ id: number; numero: string; status: string; emissao: string; valor: string }[]>`
    select id, numero, status, to_char(coalesce(data_emissao, criado_em), 'DD/MM/YYYY') as emissao, valor::text from notas
    where emit_cnpj = ${soDigitos(cnpj)} order by criado_em desc limit 200`;
}

/** Conversas visíveis para o usuário: o Depósito vê todas; a empresa, as suas. */
export async function listarComunicados(u: Usuario, arquivadas: boolean) {
  const empresa = u.papel === "empresa";
  if (!empresa) await exigirAtendente(u);
  return sql<Comunicado[]>`
    select c.*, m.texto as ultima, m.fornecedor as "ultimaDaEmpresa", m.criado_em as "ultimaEm",
           (m.fornecedor = ${!empresa} and m.criado_em > coalesce(${empresa ? sql`c.lido_empresa_em` : sql`c.lido_deposito_em`}, '-infinity')) as "naoLida"
    from comunicados c
    join lateral (select texto, fornecedor, criado_em from comunicado_mensagens x where x.comunicado_id = c.id order by criado_em desc, id desc limit 1) m on true
    where ${empresa ? sql`c.empresa_cnpj = ${u.empresa_cnpj ?? "-"}` : sql`true`}
      and ${arquivadas ? sql`c.encerrado_em is not null` : sql`c.encerrado_em is null`}
    order by m.criado_em desc limit 300`;
}

/** Uma conversa com as mensagens; marca como lida pelo lado de quem abriu. Na empresa, o autor do Depósito vira só "Depósito". */
export async function abrirComunicado(u: Usuario, id: number) {
  const empresa = u.papel === "empresa";
  if (!empresa) await exigirAtendente(u);
  const [c] = await sql<Comunicado[]>`
    select c.*, '' as ultima, false as "ultimaDaEmpresa", c.atualizado_em as "ultimaEm", false as "naoLida" from comunicados c
    where c.id = ${id} and ${empresa ? sql`c.empresa_cnpj = ${u.empresa_cnpj ?? "-"}` : sql`true`}`;
  if (!c) return null;
  const msgs = await sql<MensagemComunicado[]>`
    select id, fornecedor, autor_nome as autor, texto, criado_em from comunicado_mensagens where comunicado_id = ${id} order by criado_em, id`;
  if (empresa) await sql`update comunicados set lido_empresa_em = now() where id = ${id}`;
  else await sql`update comunicados set lido_deposito_em = now() where id = ${id}`;
  return {
    c: empresa ? { ...c, criado_por: "Depósito", encerrado_por: c.encerrado_por ? "Depósito" : null } : c,
    msgs: msgs.map((m) => (empresa && !m.fornecedor ? { ...m, autor: "Depósito" } : m)),
    // a empresa responde só depois de uma mensagem do Depósito (uma resposta por mensagem) e com a conversa aberta
    empresaPodeResponder: !c.encerrado_em && msgs.length > 0 && !msgs[msgs.length - 1].fornecedor,
  };
}

function textoValido(t: string) {
  const x = t.trim().slice(0, TAM);
  if (!x) throw new Error("Escreva a mensagem.");
  return x;
}

/** Depósito: nova conversa com a empresa (opcionalmente sobre uma NF). Devolve o id e a situação do e-mail. */
export async function novoComunicado(u: Usuario, d: { cnpj: string; notaId: number | null; assunto: string; texto: string }) {
  await exigirAtendente(u);
  const cnpj = soDigitos(d.cnpj);
  const [e] = await sql<{ nome: string }[]>`select nome from empresas where cnpj = ${cnpj}`;
  if (!e) throw new Error("Escolha a empresa.");
  const assunto = d.assunto.trim().slice(0, 150);
  if (!assunto) throw new Error("Informe o assunto.");
  const texto = textoValido(d.texto);
  let numeroNf: string | null = null;
  if (d.notaId) {
    const [n] = await sql<{ numero: string }[]>`select numero from notas where id = ${d.notaId} and emit_cnpj = ${cnpj}`;
    if (!n) throw new Error("A NF escolhida não é desta empresa.");
    numeroNf = n.numero;
  }
  const [c] = await sql<{ id: number }[]>`
    insert into comunicados (empresa_cnpj, empresa_nome, nota_id, numero_nf, assunto, criado_por, lido_deposito_em)
    values (${cnpj}, ${e.nome}, ${numeroNf ? d.notaId : null}, ${numeroNf}, ${assunto}, ${u.nome}, now()) returning id`;
  await sql`insert into comunicado_mensagens (comunicado_id, fornecedor, autor_nome, texto) values (${c.id}, false, ${u.nome}, ${texto})`;
  const email = await avisarComunicado({ id: c.id, cnpj, empresa: e.nome, nf: numeroNf, assunto, texto });
  return { id: c.id, email };
}

/** Mensagem numa conversa aberta: o Depósito escreve quando quiser (e vai e-mail); a empresa, uma vez a cada mensagem do Depósito. */
export async function responderComunicado(u: Usuario, id: number, t: string) {
  const empresa = u.papel === "empresa";
  if (!empresa) await exigirAtendente(u);
  const texto = textoValido(t);
  const [c] = await sql<{ empresa_cnpj: string; empresa_nome: string; numero_nf: string | null; assunto: string; encerrado_em: Date | null }[]>`
    select empresa_cnpj, empresa_nome, numero_nf, assunto, encerrado_em from comunicados
    where id = ${id} and ${empresa ? sql`empresa_cnpj = ${u.empresa_cnpj ?? "-"}` : sql`true`}`;
  if (!c) throw new Error("Conversa não encontrada.");
  if (c.encerrado_em) throw new Error("Esta conversa foi encerrada pelo Depósito.");
  if (empresa) {
    const [ult] = await sql<{ fornecedor: boolean }[]>`select fornecedor from comunicado_mensagens where comunicado_id = ${id} order by criado_em desc, id desc limit 1`;
    if (!ult || ult.fornecedor) throw new Error("Você já respondeu. Poderá escrever de novo quando o Depósito enviar uma nova mensagem nesta conversa.");
  }
  await sql`insert into comunicado_mensagens (comunicado_id, fornecedor, autor_nome, texto) values (${id}, ${empresa}, ${u.nome}, ${texto})`;
  await sql`update comunicados set atualizado_em = now(), ${empresa ? sql`lido_empresa_em = now()` : sql`lido_deposito_em = now()`} where id = ${id}`;
  if (empresa) return { email: null };
  return { email: await avisarComunicado({ id, cnpj: c.empresa_cnpj, empresa: c.empresa_nome, nf: c.numero_nf, assunto: c.assunto, texto }) };
}

/** Depósito: encerra (arquiva) ou reabre a conversa. */
export async function encerrarComunicado(u: Usuario, id: number, encerrar: boolean) {
  await exigirAtendente(u);
  const [c] = encerrar
    ? await sql`update comunicados set encerrado_em = now(), encerrado_por = ${u.nome}, lido_deposito_em = now() where id = ${id} and encerrado_em is null returning id`
    : await sql`update comunicados set encerrado_em = null, encerrado_por = null, atualizado_em = now() where id = ${id} and encerrado_em is not null returning id`;
  if (!c) throw new Error("Conversa não encontrada.");
}

/** Contador do menu: empresa — conversas com mensagem nova do Depósito; Depósito — respostas de empresas ainda não lidas. */
export async function comunicadosPendentes(u: Usuario) {
  const empresa = u.papel === "empresa";
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from comunicados c
    join lateral (select fornecedor, criado_em from comunicado_mensagens x where x.comunicado_id = c.id order by criado_em desc, id desc limit 1) m on true
    where c.encerrado_em is null and m.fornecedor = ${!empresa}
      and m.criado_em > coalesce(${empresa ? sql`c.lido_empresa_em` : sql`c.lido_deposito_em`}, '-infinity')
      and ${empresa ? sql`c.empresa_cnpj = ${u.empresa_cnpj ?? "-"}` : sql`true`}`;
  return r?.n ?? 0;
}

/** Sino: as conversas com novidade para este lado. */
export async function comunicadosNovos(u: Usuario) {
  const empresa = u.papel === "empresa";
  return sql<{ id: number; assunto: string; empresa_nome: string; numero_nf: string | null; texto: string; criado_em: Date }[]>`
    select c.id, c.assunto, c.empresa_nome, c.numero_nf, m.texto, m.criado_em from comunicados c
    join lateral (select texto, fornecedor, criado_em from comunicado_mensagens x where x.comunicado_id = c.id order by criado_em desc, id desc limit 1) m on true
    where c.encerrado_em is null and m.fornecedor = ${!empresa}
      and m.criado_em > coalesce(${empresa ? sql`c.lido_empresa_em` : sql`c.lido_deposito_em`}, '-infinity')
      and ${empresa ? sql`c.empresa_cnpj = ${u.empresa_cnpj ?? "-"}` : sql`true`}
    order by m.criado_em desc limit 20`;
}
