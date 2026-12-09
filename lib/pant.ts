import "server-only";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { etapasAtivas, etapasDoUsuario, registrarEvento } from "./fluxo";
import { DECISOES } from "./parecer-campos";

/**
 * NF que subsidiam uma PANT (Proposta de Alteração de Norma Técnica): a Perícia reprovou (visual ou laboratorial) e
 * mesmo assim a Técnica aprovou e o Diretor resolveu arrecadar. Os comentários do parecer orientam a PANT.
 * O mês é o da resolução do Diretor. A Técnica e o administrador geral incluem ou retiram NF da lista à mão.
 */

const TZ = "America/Sao_Paulo";
const TECNICA = "Encarregado da Divisao Tecnica";
const DIRETOR = "Resolucao do Diretor";
const APROVA_TECNICA = [0, 2]; // Aprovado, Aprovado por Decisão Gerencial
const APROVA_DIRETOR = [0, 2]; // Arrecadar, Arrecadar Parcialmente

export type NfPant = {
  id: number; numero: string; emit_nome: string; valor: number; status: string; oc: string | null;
  manual: boolean; ajuste: { observacao: string | null; por: string; em: Date } | null;
  pericia: { visual: string | null; laboratorial: string | null; obs_visual: string | null; obs_laboratorial: string | null; protocolo: string | null };
  tecnica: { decisao: string; observacao: string; em: Date } | null;
  diretor: { decisao: string; observacao: string; em: Date } | null;
};
export type ExcluidaPant = { id: number; numero: string; emit_nome: string; observacao: string | null; por: string; em: Date };

/** Quem ajusta a lista: o administrador geral e quem atua na Técnica. */
export async function podeAjustarPant(u: Usuario) {
  if (u.papel === "admin") return true;
  return etapasDoUsuario(u, await etapasAtivas()).some((e) => /t[eé]cnica/i.test(`${e.nome} ${e.setor}`));
}

const opcao = (campo: string, i: number) => DECISOES[campo]?.opcoes[i] ?? "—";

export async function nfsPant(mes: string): Promise<{ lista: NfPant[]; excluidas: ExcluidaPant[] }> {
  const ini = sql`(${mes + "-01"}::date)::timestamp at time zone ${TZ}`;
  const fim = sql`((${mes + "-01"}::date + interval '1 month'))::timestamp at time zone ${TZ}`;
  const linhas = await sql`
    with dec as (  -- última decisão assinada de cada campo, por NF
      select distinct on (nota_id, campo) nota_id, campo, (decisao->>'opcao')::int as opcao, coalesce(decisao->>'observacao', '') as observacao, concluido_em as em
      from assinaturas_token where concluido_em is not null and decisao is not null and campo in (${TECNICA}, ${DIRETOR})
      order by nota_id, campo, concluido_em desc
    ), lau as (    -- último parecer (laudo) da Perícia
      select distinct on (nota_id) nota_id, protocolo, dados->'formulario' as f from laudos order by nota_id, criado_em desc
    )
    select n.id, n.numero, n.emit_nome, n.valor, n.status, n.oc,
           t.opcao as t_opcao, t.observacao as t_obs, t.em as t_em, d.opcao as d_opcao, d.observacao as d_obs, d.em as d_em,
           lau.protocolo, lau.f->>'resultado_visual' as visual, lau.f->>'resultado_laboratorial' as laboratorial,
           lau.f->>'obs_visual' as obs_visual, lau.f->>'obs_laboratorial' as obs_laboratorial,
           a.incluir, a.mes as a_mes, a.observacao as a_obs, a.por as a_por, a.em as a_em
    from notas n
    left join dec t on t.nota_id = n.id and t.campo = ${TECNICA}
    left join dec d on d.nota_id = n.id and d.campo = ${DIRETOR}
    left join lau on lau.nota_id = n.id
    left join pant_ajustes a on a.nota_id = n.id
    where (a.incluir and a.mes = ${mes})
       or ((a.nota_id is null or not a.incluir) and d.em >= ${ini} and d.em < ${fim}
           and (lau.f->>'resultado_visual' = 'Reprovado' or lau.f->>'resultado_laboratorial' = 'Reprovado')
           and t.opcao in ${sql(APROVA_TECNICA)} and d.opcao in ${sql(APROVA_DIRETOR)})
    order by coalesce(d.em, a.em), n.numero`;
  const lista: NfPant[] = [];
  const excluidas: ExcluidaPant[] = [];
  for (const r of linhas) {
    if (r.incluir === false) { excluidas.push({ id: r.id, numero: r.numero, emit_nome: r.emit_nome, observacao: r.a_obs, por: r.a_por, em: r.a_em }); continue; }
    const manual = r.incluir === true;
    lista.push({
      id: r.id, numero: r.numero, emit_nome: r.emit_nome, valor: Number(r.valor), status: r.status, oc: r.oc, manual,
      ajuste: manual ? { observacao: r.a_obs, por: r.a_por, em: r.a_em } : null,
      pericia: { visual: r.visual, laboratorial: r.laboratorial, obs_visual: r.obs_visual, obs_laboratorial: r.obs_laboratorial, protocolo: r.protocolo },
      tecnica: r.t_opcao === null ? null : { decisao: opcao(TECNICA, r.t_opcao), observacao: r.t_obs, em: r.t_em },
      diretor: r.d_opcao === null ? null : { decisao: opcao(DIRETOR, r.d_opcao), observacao: r.d_obs, em: r.d_em },
    });
  }
  return { lista, excluidas };
}

/** Inclui (no mês informado) ou retira uma NF da lista de PANT; desfazer volta ao critério automático. */
export async function ajustarPant(u: Usuario, d: { numero?: string; notaId?: number; acao: "incluir" | "retirar" | "desfazer"; mes: string; observacao: string }) {
  if (!(await podeAjustarPant(u))) throw new Error("Só a Técnica e o administrador geral ajustam a lista de PANT.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.mes)) throw new Error("Mês inválido.");
  const obs = d.observacao.trim().slice(0, 500);
  let notaId = d.notaId;
  if (!notaId) {
    const num = String(d.numero ?? "").replace(/\D/g, "").replace(/^0+/, "");
    if (!num) throw new Error("Informe o número da NF.");
    const achadas = await sql`select id, numero, emit_nome from notas where categoria = 'nf' and ltrim(numero, '0') = ${num} order by recebida_em desc`;
    if (!achadas.length) throw new Error(`NF ${num} não encontrada.`);
    if (achadas.length > 1) throw new Error(`Há ${achadas.length} NF com o número ${num} (${achadas.map((a) => a.emit_nome).join("; ")}). Inclua pela página da NF.`);
    notaId = achadas[0].id as number;
  }
  const [n] = await sql`select numero from notas where id = ${notaId}`;
  if (!n) throw new Error("NF não encontrada.");
  if (d.acao === "desfazer") {
    await sql`delete from pant_ajustes where nota_id = ${notaId}`;
    await registrarEvento(sql, { nota_id: notaId, tipo: "ajuste", usuario: u, texto: "Lista de PANT: ajuste manual desfeito (vale o critério automático)." });
    return n.numero as string;
  }
  if (obs.length < 5) throw new Error("Escreva a observação (ex.: o que a PANT deve tratar, ou por que a NF sai da lista).");
  const incluir = d.acao === "incluir";
  await sql`insert into pant_ajustes (nota_id, incluir, mes, observacao, por) values (${notaId}, ${incluir}, ${incluir ? d.mes : null}, ${obs}, ${u.nome})
            on conflict (nota_id) do update set incluir = excluded.incluir, mes = excluded.mes, observacao = excluded.observacao, por = excluded.por, em = now()`;
  await registrarEvento(sql, { nota_id: notaId, tipo: "ajuste", usuario: u,
    texto: incluir ? `Incluída na lista de NF que subsidiam PANT (${d.mes}). ${obs}` : `Retirada da lista de NF que subsidiam PANT. ${obs}` });
  return n.numero as string;
}
