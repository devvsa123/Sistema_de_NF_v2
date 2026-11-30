import "server-only";
import { sql } from "./db";
import { hashSenha, podeGerirUsuarios, validarSenhaNova, type Usuario } from "./auth";
import { soDigitos } from "./format";

/**
 * Cadastro do fornecedor feito por ele mesmo (página pública): a solicitação chega pré-preenchida para o administrador de
 * usuários, que aprova (cria o acesso com o CNPJ como login e perfil Fornecedor) ou recusa.
 */

/** Dígitos verificadores do CNPJ. */
export function cnpjValido(v: string) {
  const c = soDigitos(v);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const dv = (base: string) => {
    let soma = 0, peso = base.length - 7;
    for (const d of base) { soma += Number(d) * peso--; if (peso < 2) peso = 9; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(c.slice(0, 12)) === Number(c[12]) && dv(c.slice(0, 13)) === Number(c[13]);
}

export type Solicitacao = {
  id: number; cnpj: string; razao_social: string; responsavel: string; email: string; telefone: string | null; status: string;
  motivo: string | null; criado_em: Date; decidido_em: Date | null; decidido_por: string | null; empresa_existente: string | null;
};

export async function solicitarCadastro(d: { cnpj: string; razao_social: string; responsavel: string; email: string; telefone: string; senha: string; confirmar: string }) {
  const cnpj = soDigitos(d.cnpj);
  if (!cnpjValido(cnpj)) throw new Error("CNPJ inválido. Confira os 14 dígitos.");
  const razao = d.razao_social.trim().slice(0, 200), responsavel = d.responsavel.trim().slice(0, 120);
  const email = d.email.trim().toLowerCase().slice(0, 120), telefone = d.telefone.trim().slice(0, 40);
  if (!razao || !responsavel) throw new Error("Informe a razão social e o nome do responsável.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Informe um e-mail válido.");
  if (!telefone) throw new Error("Informe um telefone para contato.");
  const erroSenha = validarSenhaNova(d.senha, d.confirmar);
  if (erroSenha) throw new Error(erroSenha);
  const [usuario] = await sql`select ativo from usuarios where login = ${cnpj}`;
  if (usuario) throw new Error(usuario.ativo ? "Este CNPJ já tem acesso ao sistema. Entre com o CNPJ e a senha; se esqueceu a senha, procure o Depósito." : "O acesso deste CNPJ está desativado. Procure o Depósito.");
  const [pendente] = await sql`select id from solicitacoes_cadastro where cnpj = ${cnpj} and status = 'pendente'`;
  if (pendente) throw new Error("Já existe uma solicitação de acesso para este CNPJ aguardando aprovação.");
  const [{ n }] = await sql`select count(*)::int as n from solicitacoes_cadastro where criado_em > now() - interval '1 hour'`;
  if (n > 30) throw new Error("Muitas solicitações no momento. Tente de novo mais tarde.");
  await sql`insert into solicitacoes_cadastro (cnpj, razao_social, responsavel, email, telefone, senha_hash)
            values (${cnpj}, ${razao}, ${responsavel}, ${email}, ${telefone}, ${await hashSenha(d.senha)})`;
}

/** Para o login: o CNPJ tem uma solicitação aguardando aprovação (ou recusada)? */
export async function situacaoSolicitacao(login: string) {
  const [s] = await sql`select status, motivo from solicitacoes_cadastro where cnpj = ${soDigitos(login)} order by id desc limit 1`;
  if (!s) return null;
  if (s.status === "pendente") return "Sua solicitação de acesso ainda está aguardando a aprovação do Depósito.";
  if (s.status === "recusada") return `Sua solicitação de acesso foi recusada${s.motivo ? `: ${s.motivo}` : ""}.`;
  return null;
}

export async function listarSolicitacoes(u: Usuario) {
  if (!podeGerirUsuarios(u)) return [];
  return sql<Solicitacao[]>`
    select s.id, s.cnpj, s.razao_social, s.responsavel, s.email, s.telefone, s.status, s.motivo, s.criado_em, s.decidido_em, s.decidido_por,
           e.nome as empresa_existente
    from solicitacoes_cadastro s left join empresas e on e.cnpj = s.cnpj
    where s.status = 'pendente' or s.decidido_em > now() - interval '30 days'
    order by s.status <> 'pendente', s.criado_em desc limit 100`;
}

export async function aprovarSolicitacao(u: Usuario, id: number) {
  if (!podeGerirUsuarios(u)) throw new Error("Só o administrador de usuários aprova acessos.");
  await sql.begin(async (tx) => {
    const [s] = await tx`select * from solicitacoes_cadastro where id = ${id} and status = 'pendente' for update`;
    if (!s) throw new Error("Solicitação não encontrada ou já decidida.");
    const [existe] = await tx`select id from usuarios where login = ${s.cnpj}`;
    if (existe) throw new Error("Este CNPJ já tem um usuário. Recuse a solicitação ou edite o usuário existente.");
    await tx`insert into empresas (cnpj, nome) values (${s.cnpj}, ${s.razao_social}) on conflict (cnpj) do nothing`;
    const [novo] = await tx`insert into usuarios (login, nome, papel, empresa_cnpj, senha_hash, email, telefone, deve_trocar_senha)
                            values (${s.cnpj}, ${s.razao_social}, 'empresa', ${s.cnpj}, ${s.senha_hash}, ${s.email}, ${s.telefone}, false) returning id`;
    await tx`update solicitacoes_cadastro set status = 'aprovada', decidido_em = now(), decidido_por = ${u.nome}, usuario_id = ${novo.id}, senha_hash = '' where id = ${id}`;
  });
}

export async function recusarSolicitacao(u: Usuario, id: number, motivo: string) {
  if (!podeGerirUsuarios(u)) throw new Error("Só o administrador de usuários decide os acessos.");
  if (!motivo.trim()) throw new Error("Informe o motivo da recusa (o fornecedor verá ao tentar entrar).");
  const [s] = await sql`update solicitacoes_cadastro set status = 'recusada', motivo = ${motivo.trim().slice(0, 300)}, decidido_em = now(), decidido_por = ${u.nome}, senha_hash = ''
                        where id = ${id} and status = 'pendente' returning id`;
  if (!s) throw new Error("Solicitação não encontrada ou já decidida.");
}
