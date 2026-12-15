import "server-only";
import { sql } from "./db";
import { emailValido, separarEmails } from "./email";
import { avisosNaoEntregues, type AvisoPendente } from "./avisos-email";

/** Controle dos e-mails dos fornecedores: o do cadastro (recebe todos os avisos) e os informados nos agendamentos. */
export type EmailFornecedor = {
  id: number; nome: string; login: string; cnpj: string; ativo: boolean; acessou: boolean; telefone: string | null;
  cadastro: string[]; agendamento: string[]; agendamentos: number;
  ultimo: { situacao: string; em: Date; para: string } | null;
  pendentes: AvisoPendente[]; // avisos que não chegaram (sem e-mail ou erro) e ainda não foram reenviados
  situacao: "cadastrado" | "so_agendamento" | "sem_email";
};

export async function emailsDosFornecedores(): Promise<EmailFornecedor[]> {
  const linhas = await sql<{ id: number; nome: string; login: string; cnpj: string; ativo: boolean; acessou: boolean; telefone: string | null; email: string | null;
    contatos: string[] | null; agendamentos: number; ult_situacao: string | null; ult_em: Date | null; ult_para: string | null }[]>`
    select u.id, u.nome, u.login, coalesce(u.empresa_cnpj, u.login) as cnpj, u.ativo, u.senha_hash is not null as acessou, u.telefone, u.email,
           (select array_agg(distinct lower(trim(a.contato_email))) from agendamentos a
              where a.empresa_cnpj = coalesce(u.empresa_cnpj, u.login) and coalesce(trim(a.contato_email), '') <> '') as contatos,
           (select count(*)::int from agendamentos a where a.empresa_cnpj = coalesce(u.empresa_cnpj, u.login) and a.status <> 'rascunho') as agendamentos,
           e.situacao as ult_situacao, e.criado_em as ult_em, e.para as ult_para
    from usuarios u
    left join lateral (select situacao, criado_em, para from emails_enviados x where x.empresa_cnpj = coalesce(u.empresa_cnpj, u.login) order by criado_em desc limit 1) e on true
    where u.papel = 'empresa'
    order by u.ativo desc, u.nome`;
  const pend = await avisosNaoEntregues();
  return linhas.map((l) => {
    const cadastro = separarEmails(l.email).filter(emailValido);
    const agendamento = (l.contatos ?? []).filter((e) => emailValido(e) && !cadastro.includes(e));
    return {
      id: l.id, nome: l.nome, login: l.login, cnpj: l.cnpj, ativo: l.ativo, acessou: l.acessou, telefone: l.telefone, cadastro, agendamento, agendamentos: l.agendamentos,
      pendentes: pend.filter((p) => p.empresa_cnpj === l.cnpj),
      ultimo: l.ult_situacao ? { situacao: l.ult_situacao, em: l.ult_em!, para: l.ult_para ?? "" } : null,
      situacao: cadastro.length ? "cadastrado" : agendamento.length ? "so_agendamento" : "sem_email",
    };
  });
}

/** Fornecedores sem e-mail no cadastro: usa o(s) e-mail(s) que eles mesmos informaram nos agendamentos. ids vazio = todos. */
export async function copiarEmailsDosAgendamentos(ids: number[] = []) {
  const lista = (await emailsDosFornecedores()).filter((f) => !f.cadastro.length && f.agendamento.length && (!ids.length || ids.includes(f.id)));
  for (const f of lista) await sql`update usuarios set email = ${f.agendamento.slice(0, 5).join(", ")} where id = ${f.id} and coalesce(trim(email), '') = ''`;
  return lista.length;
}
