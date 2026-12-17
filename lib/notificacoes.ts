import "server-only";
import { sql } from "./db";
import { podeGerirUsuarios, type Usuario } from "./auth";
import { podeAnalisarAgendamento, reservasDoFornecedor } from "./agendamento";
import { cnpj } from "./format";
import { comunicadosNovos } from "./comunicados";

/**
 * Notificações do sino (além das mensagens em que a pessoa foi marcada):
 * - administrador de usuários: pedidos de acesso de fornecedores aguardando aprovação;
 * - quem confere agendamentos: agendamentos aguardando conferência e mensagens novas de fornecedores;
 * - fornecedor: novidades do Depósito nos seus agendamentos (mensagens, confirmação, ajustes pedidos, recusa).
 * Somem quando a pessoa age: aprova/recusa, confere, ou abre o agendamento.
 */
export type Notificacao = { chave: string; tipo: "cadastro" | "agendamento" | "mensagem" | "novidade"; titulo: string; texto: string; href: string; em: string };

export async function notificacoesDe(u: Usuario): Promise<Notificacao[]> {
  const saida: Notificacao[] = [];
  if (podeGerirUsuarios(u)) {
    const cad = await sql<{ id: number; razao_social: string; cnpj: string; responsavel: string; criado_em: Date }[]>`
      select id, razao_social, cnpj, responsavel, criado_em from solicitacoes_cadastro where status = 'pendente' order by criado_em limit 20`;
    for (const c of cad)
      saida.push({ chave: `cad:${c.id}`, tipo: "cadastro", titulo: "Pedido de acesso de fornecedor", texto: `${c.razao_social} · CNPJ ${cnpj(c.cnpj)} · ${c.responsavel}`, href: "/admin/usuarios", em: c.criado_em.toISOString() });
  }
  if (u.papel === "empresa") {
    // novidades do Depósito depois da última vez que o fornecedor abriu o agendamento
    const nov = await sql<{ id: number; codigo: string; numero_nf: string; texto: string; mensagem: boolean; criado_em: Date; n: number }[]>`
      select distinct on (a.id) a.id, a.codigo, a.numero_nf, e.texto, e.mensagem, e.criado_em,
             count(*) over (partition by a.id)::int as n
      from agendamentos a join agendamento_eventos e on e.agendamento_id = a.id and not e.fornecedor and e.usuario_nome <> 'Sistema'
      left join agendamento_leituras l on l.agendamento_id = a.id and l.usuario_id = ${u.id}
      where a.empresa_cnpj = ${u.empresa_cnpj ?? "-"} and e.criado_em > coalesce(l.lido_em, '-infinity')
      order by a.id, e.criado_em desc limit 30`;
    // vagas reservadas pelo Depósito, aguardando o fornecedor enviar a NF (somem quando ele agenda no dia)
    for (const r of u.empresa_cnpj ? await reservasDoFornecedor(u.empresa_cnpj) : [])
      saida.push({ chave: `res:${r.id}`, tipo: "novidade", titulo: "Vaga reservada para a sua entrega",
        texto: `${r.data.split("-").reverse().join("/")}, ${r.inicio}–${r.fim}. Envie a NF em Novo agendamento e escolha este horário.`,
        href: "/agendamentos/novo", em: r.criado_em.toISOString() });
    for (const c of await comunicadosNovos(u))
      saida.push({ chave: `com:${c.id}:${c.criado_em.getTime()}`, tipo: "mensagem", titulo: `Mensagem do Depósito · ${c.assunto}${c.numero_nf ? ` (NF ${c.numero_nf})` : ""}`,
        texto: c.texto, href: `/comunicados?id=${c.id}`, em: c.criado_em.toISOString() });
    for (const x of nov)
      saida.push({ chave: `ag:${x.id}:${x.criado_em.getTime()}`, tipo: x.mensagem ? "mensagem" : "novidade",
        titulo: `${x.mensagem ? "Mensagem do Depósito" : "Atualização"} · entrega ${x.codigo} (NF ${x.numero_nf})${x.n > 1 ? ` · ${x.n} novidades` : ""}`,
        texto: x.texto, href: `/agendamentos/${x.id}${x.mensagem ? "#conversa" : ""}`, em: x.criado_em.toISOString() });
  } else if (await podeAnalisarAgendamento(u)) {
    const [conferir, msgs] = await Promise.all([
      sql<{ id: number; codigo: string; empresa_nome: string; numero_nf: string; atualizado_em: Date }[]>`
        select id, codigo, empresa_nome, numero_nf, atualizado_em from agendamentos where status = 'solicitado' order by atualizado_em limit 20`,
      sql<{ id: number; codigo: string; empresa_nome: string; numero_nf: string; texto: string; criado_em: Date }[]>`
        select distinct on (a.id) a.id, a.codigo, a.empresa_nome, a.numero_nf, e.texto, e.criado_em
        from agendamentos a join agendamento_eventos e on e.agendamento_id = a.id and e.mensagem and e.fornecedor
        left join agendamento_leituras l on l.agendamento_id = a.id and l.usuario_id = ${u.id}
        where e.criado_em > coalesce(l.lido_em, '-infinity')
        order by a.id, e.criado_em desc limit 20`,
    ]);
    for (const c of await comunicadosNovos(u))
      saida.push({ chave: `com:${c.id}:${c.criado_em.getTime()}`, tipo: "mensagem", titulo: `Resposta de ${c.empresa_nome} · ${c.assunto}${c.numero_nf ? ` (NF ${c.numero_nf})` : ""}`,
        texto: c.texto, href: `/comunicados?id=${c.id}`, em: c.criado_em.toISOString() });
    for (const m of msgs)
      saida.push({ chave: `agm:${m.id}:${m.criado_em.getTime()}`, tipo: "mensagem", titulo: `Mensagem de ${m.empresa_nome} · entrega ${m.codigo} (NF ${m.numero_nf})`, texto: m.texto, href: `/agendamentos/${m.id}#conversa`, em: m.criado_em.toISOString() });
    for (const a of conferir)
      saida.push({ chave: `agc:${a.id}:${a.atualizado_em.getTime()}`, tipo: "agendamento", titulo: "Agendamento aguardando conferência", texto: `${a.empresa_nome} · NF ${a.numero_nf} · entrega ${a.codigo}`, href: `/agendamentos/${a.id}`, em: a.atualizado_em.toISOString() });
  }
  return saida.sort((a, b) => b.em.localeCompare(a.em));
}

/** Registra que o usuário abriu o agendamento (as novidades até agora deixam de ser notificação). */
export async function marcarAgendamentoLido(u: Usuario, agendamentoId: number) {
  await sql`insert into agendamento_leituras (agendamento_id, usuario_id) values (${agendamentoId}, ${u.id})
            on conflict (agendamento_id, usuario_id) do update set lido_em = now()`;
}
