"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { exigirAdmin, exigirGestorUsuarios, exigirUsuario, hashSenha, podeGerirUsuarios, validarSenhaNova } from "@/lib/auth";
import { soDigitos } from "@/lib/format";
import { emailValido, separarEmails } from "@/lib/email";
import { copiarEmailsDosAgendamentos, emailsDosFornecedores } from "@/lib/emails-fornecedores";
import { avisosNaoEntregues, reenviarAvisos } from "@/lib/avisos-email";
import { podeAnalisarAgendamento } from "@/lib/agendamento";
import { importarNotas, importarUsuarios, type Linha } from "@/lib/importar";
import { etapasAtivas, setorReprovadas } from "@/lib/fluxo";
import type { Estado } from "@/components/FormAcao";

const campo = (f: FormData, nome: string) => String(f.get(nome) ?? "").trim();
const marcado = (f: FormData, nome: string) => f.get(nome) === "on";
const msg = (e: unknown) => {
  const m = e instanceof Error ? e.message : "Erro inesperado.";
  if (m.includes("etapas_nome_ativo")) return "Já existe uma etapa com esse nome.";
  if (m.includes("usuarios_login_key")) return "Já existe um usuário com esse login.";
  return m;
};

async function renumerar(tx: typeof sql) {
  await tx`update etapas e set ordem = x.n from (select id, row_number() over (order by ordem, id) as n from etapas where ativo) x where x.id = e.id`;
}

// ---------- Caminho de tramitação ----------

export async function acaoSalvarEtapa(_: Estado, f: FormData): Promise<Estado> {
  await exigirAdmin();
  const id = Number(f.get("id")) || null;
  const nome = campo(f, "nome").slice(0, 60);
  const prazo = Math.max(1, Math.min(365, Number(f.get("prazo_dias")) || 0));
  const setor = campo(f, "setor").slice(0, 60) || nome;
  if (!nome) return { erro: "Informe o nome da etapa." };
  if (["finalizada", "reprovada", "arquivada", "cadastro"].includes(nome.toLowerCase())) return { erro: "Esse nome é reservado pelo sistema." };
  try {
    await sql.begin(async (tx) => {
      if (marcado(f, "entrada_sob_medida")) await tx`update etapas set entrada_sob_medida = false`;
      if (id) {
        await tx`update etapas set nome = ${nome}, setor = ${setor}, prazo_dias = ${prazo}, permite_reprovar = ${marcado(f, "permite_reprovar")}, emite_laudo = ${marcado(f, "emite_laudo")}, emite_docs_recebimento = ${marcado(f, "emite_docs_recebimento")},
                   exige_arrecadacao = ${marcado(f, "exige_arrecadacao")}, faz_armazenagem = ${marcado(f, "faz_armazenagem")},
                   entrada_sob_medida = ${marcado(f, "entrada_sob_medida")}, edita_id_pa = ${marcado(f, "edita_id_pa")}, altera_id_pa_sempre = ${marcado(f, "altera_id_pa_sempre")} where id = ${id} and ativo`;
      } else {
        await tx`insert into etapas (nome, setor, prazo_dias, ordem) values (${nome}, ${setor}, ${prazo}, (select coalesce(max(ordem), 0) + 1 from etapas where ativo))`;
      }
      // quem é de um setor passa a ter todas as etapas dele
      await tx`insert into usuario_etapas (usuario_id, etapa_id)
                 select distinct ue.usuario_id, e2.id from usuario_etapas ue
                 join etapas e1 on e1.id = ue.etapa_id and e1.ativo join etapas e2 on e2.setor = e1.setor and e2.ativo
               on conflict do nothing`;
    });
  } catch (e) {
    return { erro: msg(e) };
  }
  updateTag("etapas"); // o cache curto das etapas (lib/fluxo.ts) reflete a mudança na hora
  revalidatePath("/", "layout");
  return { ok: id ? "Etapa salva." : "Etapa adicionada ao final do caminho." };
}

export async function acaoMoverEtapa(id: number, direcao: number) {
  await exigirAdmin();
  await sql.begin(async (tx) => {
    await renumerar(tx as never);
    const [e] = await tx`select id, ordem from etapas where id = ${id} and ativo`;
    if (!e) return;
    const [viz] = await tx`select id, ordem from etapas where ativo and ordem = ${e.ordem + (direcao < 0 ? -1 : 1)}`;
    if (!viz) return;
    await tx`update etapas set ordem = ${viz.ordem} where id = ${e.id}`;
    await tx`update etapas set ordem = ${e.ordem} where id = ${viz.id}`;
  });
  updateTag("etapas");
  revalidatePath("/", "layout");
}

export async function acaoRemoverEtapa(_: Estado, f: FormData): Promise<Estado> {
  await exigirAdmin();
  const id = Number(f.get("id"));
  const [r] = await sql`select (select count(*)::int from notas where etapa_id = ${id} and status in ('em_tramite','reprovada')) as abertas,
                               (select count(*)::int from etapas where ativo) as total`;
  if (r.abertas > 0) return { erro: `Há ${r.abertas} NF nesta etapa. Tramite-as para outra etapa antes de remover.` };
  if (r.total <= 1) return { erro: "O caminho precisa ter pelo menos uma etapa." };
  await sql.begin(async (tx) => {
    // a etapa é apenas desativada, para preservar o histórico das NF que passaram por ela
    await tx`update etapas set ativo = false, entrada_sob_medida = false where id = ${id}`;
    await tx`delete from usuario_etapas where etapa_id = ${id}`;
    await renumerar(tx as never);
  });
  updateTag("etapas");
  revalidatePath("/", "layout");
  return { ok: "Etapa removida do caminho." };
}

export async function acaoPrazoReprovada(_: Estado, f: FormData): Promise<Estado> {
  await exigirAdmin();
  const prazo = Math.max(1, Math.min(365, Number(f.get("prazo")) || 10));
  await sql`insert into config (chave, valor) values ('prazo_reprovada', ${String(prazo)}) on conflict (chave) do update set valor = excluded.valor`;
  const setor = campo(f, "setor_reprovadas").slice(0, 60);
  if (setor) {
    await sql`insert into config (chave, valor) values ('setor_reprovadas', ${setor}) on conflict (chave) do update set valor = excluded.valor`;
    await sql`update usuarios u set trata_reprovadas = exists (select 1 from usuario_etapas ue join etapas e on e.id = ue.etapa_id and e.ativo and e.setor = ${setor} where ue.usuario_id = u.id)
              where papel = 'interno'`;
  }
  updateTag("config"); // idem para o prazo de reprovada em cache
  revalidatePath("/", "layout");
  return { ok: "Prazo salvo." };
}

// ---------- Usuários ----------

export async function acaoSalvarUsuario(_: Estado, f: FormData): Promise<Estado> {
  const quem = await exigirGestorUsuarios();
  const geral = quem.papel === "admin";
  const id = Number(f.get("id")) || null;
  const login = soDigitos(campo(f, "login"));
  const nome = campo(f, "nome").slice(0, 120);
  const papel = campo(f, "papel");
  const senha = String(f.get("senha") ?? "");
  const ativo = id ? marcado(f, "ativo") : true;
  if (!login || !nome) return { erro: "Informe nome e login (NIP ou CNPJ, somente números)." };
  if (!["admin", "interno", "consulta", "empresa"].includes(papel)) return { erro: "Perfil inválido." };

  const [alvo] = id ? await sql`select papel, gerencia_usuarios, ativo from usuarios where id = ${id}` : [];
  if (id && !alvo) return { erro: "Usuário não encontrado." };
  if (!geral) {
    // O administrador de usuários só cadastra empresas/fornecedores. Criar ou alterar
    // usuário interno (etapas, flags, Vice-Diretor, senha, desativação) é do administrador
    // geral: sem isso, o gestor concedia acesso a si mesmo ou assumia a conta de outro
    // interno resetando a senha dele (auditoria de segurança, achado S1).
    if (papel !== "empresa" || (alvo && alvo.papel !== "empresa"))
      return { erro: "O administrador de usuários só cadastra empresas/fornecedores. Usuários internos são criados e alterados pelo administrador geral." };
  }
  if (id === quem.id && (papel !== quem.papel || !ativo)) return { erro: "Você não pode alterar o seu próprio perfil ou desativar o seu acesso." };
  if (alvo?.papel === "admin" && (papel !== "admin" || !ativo)) {
    const [r] = await sql`select count(*)::int as n from usuarios where papel = 'admin' and ativo and id <> ${id}`;
    if (r.n === 0) return { erro: "O sistema precisa ter pelo menos um administrador geral ativo." };
  }
  if (!id && !senha) return { erro: "Defina uma senha inicial." };
  if (senha) {
    const erro = validarSenhaNova(senha, senha);
    if (erro) return { erro };
  }
  const emails = separarEmails(campo(f, "email"));
  const invalidos = emails.filter((e) => !emailValido(e));
  if (invalidos.length) return { erro: `E-mail inválido: ${invalidos.join(", ")}. Para mais de um, separe por vírgula.` };
  if (emails.length > 5) return { erro: "Informe no máximo 5 e-mails." };
  const telefone = campo(f, "telefone").slice(0, 40) || null;
  const cnpjEmpresa = papel === "empresa" ? soDigitos(campo(f, "empresa_cnpj")) || login : null;
  if (papel === "empresa" && cnpjEmpresa!.length !== 14) return { erro: "Para fornecedores, informe o CNPJ com 14 dígitos." };
  const vice = papel === "interno" && marcado(f, "vice_diretor");
  const todasEtapas = await etapasAtivas();
  const setores = papel === "interno" ? f.getAll("setores").map(String) : [];
  if (vice) {
    // o Vice-Diretor tramita e assina na etapa do Diretor
    const dir = todasEtapas.find((e) => /diretor/i.test(`${e.setor} ${e.nome}`));
    if (!dir) return { erro: "Não há etapa do Diretor ativa no caminho da NF." };
    if (!setores.includes(dir.setor)) setores.push(dir.setor);
  }
  const etapas = todasEtapas.filter((e) => setores.includes(e.setor)).map((e) => e.id);
  const reprovadas = setores.includes(await setorReprovadas());
  const hash = senha ? await hashSenha(senha) : null;
  const gerencia = (papel === "interno" || papel === "consulta") && (geral ? marcado(f, "gerencia_usuarios") : !!alvo?.gerencia_usuarios);
  let salvo = id;
  try {
    salvo = await sql.begin(async (tx) => {
      if (cnpjEmpresa) await tx`insert into empresas (cnpj, nome) values (${cnpjEmpresa}, ${nome}) on conflict (cnpj) do nothing`;
      const dados = {
        login, nome, papel, empresa_cnpj: cnpjEmpresa, ativo, gerencia_usuarios: gerencia, email: emails.length ? [...new Set(emails)].join(", ") : null, telefone,
        pode_cadastrar: papel === "interno" && marcado(f, "pode_cadastrar"),
        analisa_agendamento: papel === "interno" && marcado(f, "analisa_agendamento"),
        trata_reprovadas: papel === "interno" && reprovadas,
        vice_diretor: vice,
      };
      let uid = id;
      if (id) {
        await tx`update usuarios set ${tx(dados)} where id = ${id}`;
        if (hash) {
          // senha definida por outra pessoa: troca obrigatória no primeiro acesso
          await tx`update usuarios set senha_hash = ${hash}, senha_legado_sha256 = null, deve_trocar_senha = ${id !== quem.id || marcado(f, "deve_trocar")}, falhas_login = 0, bloqueado_ate = null where id = ${id}`;
          await tx`delete from sessoes where usuario_id = ${id} and usuario_id <> ${quem.id}`;
        }
        if (!ativo) await tx`delete from sessoes where usuario_id = ${id}`;
      } else {
        const [u] = await tx`insert into usuarios ${tx({ ...dados, senha_hash: hash, deve_trocar_senha: true /* senha inicial definida por outra pessoa: troca obrigatória no 1º acesso */ })} returning id`;
        uid = u.id;
      }
      await tx`delete from usuario_etapas where usuario_id = ${uid}`;
      for (const e of etapas) await tx`insert into usuario_etapas (usuario_id, etapa_id) select ${uid}, id from etapas where id = ${e} and ativo`;
      return uid;
    });
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/admin/usuarios");
  // fornecedor com e-mail e avisos que não chegaram: volta ao cadastro, que mostra o botão de reenviar
  if (cnpjEmpresa && emails.length && salvo && (await avisosNaoEntregues(cnpjEmpresa)).length) redirect(`/admin/usuarios/${salvo}?reenviar=1`);
  redirect("/admin/usuarios");
}

/** Exclui um usuário. Somente o administrador geral. O histórico das NF continua com o nome dele. */
export async function acaoExcluirUsuario(_: Estado, f: FormData): Promise<Estado> {
  const quem = await exigirAdmin();
  const id = Number(f.get("id"));
  if (!id) return { erro: "Usuário inválido." };
  if (id === quem.id) return { erro: "Você não pode excluir o seu próprio usuário." };
  const [alvo] = await sql`select nome, papel from usuarios where id = ${id}`;
  if (!alvo) return { erro: "Usuário não encontrado." };
  if (alvo.papel === "admin") {
    const [r] = await sql`select count(*)::int as n from usuarios where papel = 'admin' and ativo and id <> ${id}`;
    if (r.n === 0) return { erro: "O sistema precisa ter pelo menos um administrador geral ativo." };
  }
  await sql`delete from usuarios where id = ${id}`;
  revalidatePath("/admin/usuarios");
  redirect(`/admin/usuarios?excluido=${encodeURIComponent(alvo.nome)}`);
}

// ---------- Importação da planilha antiga ----------

function validarLote(linhas: unknown): linhas is Linha[] {
  return Array.isArray(linhas) && linhas.length <= 200 && linhas.every((l) => l && typeof l === "object");
}

export async function acaoImportarUsuarios(linhas: Linha[]) {
  await exigirAdmin();
  if (!validarLote(linhas)) return { importadas: 0, ignoradas: 0, erros: ["Lote inválido."] };
  return importarUsuarios(linhas);
}

export async function acaoImportarNotas(linhas: Linha[]) {
  await exigirAdmin();
  if (!validarLote(linhas)) return { importadas: 0, ignoradas: 0, erros: ["Lote inválido."] };
  const r = await importarNotas(linhas);
  revalidatePath("/", "layout");
  return r;
}

/** Tolerância da fila (FIFO), em dias: padrão e por etapa (vazio = usa o padrão). Somente o administrador geral. */
export async function acaoSalvarToleranciaFila(_: Estado, f: FormData): Promise<Estado> {
  await exigirAdmin();
  const ler = (v: string) => {
    const t = v.replace(",", ".").trim();
    if (!t) return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || n > 365) throw new Error("Informe dias entre 0 e 365 (ex.: 2 ou 1,5).");
    return Math.round(n * 10) / 10;
  };
  try {
    const padrao = ler(campo(f, "padrao")) ?? 0;
    const porEtapa: Record<number, number | null> = {};
    for (const e of await etapasAtivas()) porEtapa[e.id] = ler(campo(f, `etapa_${e.id}`));
    const { salvarToleranciaFila } = await import("@/lib/gestao");
    await salvarToleranciaFila(padrao, porEtapa);
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Erro ao salvar." };
  }
  revalidatePath("/gerencial");
  return { ok: "Tolerância da fila salva. Os indicadores já foram recalculados." };
}

export async function acaoCopiarEmailsAgendamento(_: Estado, f: FormData): Promise<Estado> {
  await exigirGestorUsuarios();
  const id = Number(f.get("id")) || 0;
  const n = await copiarEmailsDosAgendamentos(id ? [id] : []);
  revalidatePath("/admin/usuarios/emails");
  revalidatePath("/admin/usuarios");
  redirect(`/admin/usuarios/emails?copiados=${n}`);
}

/** Reenvia os avisos que não chegaram ao fornecedor: um aviso (id), os de uma empresa (cnpj) ou todos os de quem já tem e-mail (todos). */
export async function acaoReenviarAvisos(_: Estado, f: FormData): Promise<Estado> {
  const u = await exigirUsuario();
  if (!(u.papel === "admin" || podeGerirUsuarios(u) || (await podeAnalisarAgendamento(u)))) return { erro: "Seu perfil não reenvia avisos." };
  let ids: number[];
  const id = Number(f.get("id")) || 0, cnpj = soDigitos(campo(f, "cnpj"));
  if (id) ids = [id];
  else if (cnpj) ids = (await avisosNaoEntregues(cnpj)).map((a) => a.id);
  else {
    const comEmail = (await emailsDosFornecedores()).filter((x) => x.situacao !== "sem_email").flatMap((x) => x.pendentes.map((p) => p.id));
    ids = comEmail;
  }
  if (!ids.length) return { ok: "Nenhum aviso pendente para reenviar." };
  let r;
  try { r = await reenviarAvisos(u.nome, ids); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/admin/usuarios/emails");
  revalidatePath("/admin/agendamento");
  revalidatePath("/admin/usuarios");
  const partes = [r.enviados && `${r.enviados} enviado(s)`, r.semEmail && `${r.semEmail} continua(m) sem e-mail cadastrado`, r.erros && `${r.erros} com erro`, r.ignorados && `${r.ignorados} sem dados para reenviar`].filter(Boolean);
  const texto = r.enviados ? `Reenvio dos avisos: ${partes.join(" · ")}.` : `Nenhum aviso enviado: ${partes.join(" · ") || "nada a reenviar"}.`;
  // o quadro com o botão some depois do reenvio: o resultado aparece na página de volta
  const voltar = campo(f, "voltar");
  if (voltar.startsWith("/") && !voltar.startsWith("//")) redirect(`${voltar.split("?")[0]}?reenvio=${encodeURIComponent(texto)}`);
  return r.enviados ? { ok: texto } : { erro: texto };
}
