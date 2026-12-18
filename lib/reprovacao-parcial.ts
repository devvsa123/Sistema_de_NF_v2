import "server-only";
import type { Tx } from "./db";
import type { Usuario } from "./auth";
import type { ItemNF } from "./nfe";
import type { ResultadoItem } from "./laudo";
import { registrarEvento } from "./fluxo";

/**
 * Reprovação parcial na perícia. O perito aprova ou reprova cada item no Parecer da Divisão Técnica; quando a NF é reprovada
 * (ação "Reprovar") e só parte dos itens foi reprovada:
 * - a NF segue no trâmite, na mesma etapa, como NF PARCIAL, só com os itens aprovados (e o valor deles);
 * - os itens reprovados vão para um registro separado da mesma NF, com a situação Reprovada (aguardando retirada).
 * Se todos os itens foram reprovados (ou o parecer não tem o resultado por item), a NF inteira é reprovada, como antes.
 */

/** Resultado por item do último parecer da NF (vazio se o parecer não tem itens). */
export async function resultadoDoUltimoParecer(db: Tx, notaId: number): Promise<ResultadoItem[]> {
  const [l] = await db`select dados from laudos where nota_id = ${notaId} order by criado_em desc, id desc limit 1`;
  return ((l?.dados as { formulario?: { itens?: ResultadoItem[] } } | undefined)?.formulario?.itens ?? []);
}

/** Itens reprovados no último parecer, se for uma reprovação PARCIAL (há itens aprovados e reprovados). */
export async function reprovacaoParcialPendente(db: Tx, notaId: number) {
  const itens = await resultadoDoUltimoParecer(db, notaId);
  const rep = itens.filter((i) => i.resultado === "Reprovado");
  return rep.length && rep.length < itens.length ? { reprovados: rep, total: itens.length } : null;
}

const linha = (i: { n: number; descricao: string }, obs?: string) => `item ${i.n} – ${i.descricao}${obs ? ` (${obs})` : ""}`;

/** Separa os itens reprovados num registro reprovado e deixa a NF como parcial no trâmite. Devolve o id do registro reprovado. */
export async function separarItensReprovados(tx: Tx, u: Usuario, notaId: number, rep: ResultadoItem[], op: { obs: string; visual?: string; laboratorial?: string }) {
  const [o] = await tx`select * from notas where id = ${notaId} for update`;
  const itens = (o.itens ?? []) as ItemNF[];
  const nrs = new Set(rep.map((i) => i.n));
  const reprovados = itens.filter((i) => nrs.has(i.n));
  const aprovados = itens.filter((i) => !nrs.has(i.n));
  if (!reprovados.length || !aprovados.length) return null; // os itens da NF mudaram desde o parecer: reprova a NF inteira
  const obsDe = new Map(rep.map((i) => [i.n, i.obs.trim()]));
  const valorRep = Math.round(reprovados.reduce((s, i) => s + (Number(i.vTotal) || 0), 0) * 100) / 100;
  const valorApr = Math.max(0, Math.round((Number(o.valor) - valorRep) * 100) / 100);
  const descRep = reprovados.map((i) => linha(i, obsDe.get(i.n))).join("; ");
  const motivo = `Itens reprovados na perícia (separados na NF reprovada parcialmente): ${reprovados.map((i) => linha(i)).join("; ")}`;
  const detalhe = [op.visual && `Perícia visual: ${op.visual}`, op.laboratorial && `Perícia laboratorial: ${op.laboratorial}`, op.obs].filter(Boolean).join(" · ");

  const [n] = await tx`
    insert into notas (chave, numero, serie, emit_cnpj, emit_nome, valor, oc, empenho, data_emissao, natureza, sob_medida, status, etapa_id, etapa_desde,
                       recebida_em, tem_xml, fonte, dados, itens, busca, criado_por, tipo_nf, tipo_nf_motivo, id_pa, exige_id_pa,
                       reprov_visual, reprov_laboratorial, indicacao_reprovacao, reprovacao_parcial_de, itens_reprovados)
    values (${o.chave}, ${o.numero}, ${o.serie}, ${o.emit_cnpj}, ${o.emit_nome}, ${valorRep}, ${o.oc}, ${o.empenho}, ${o.data_emissao}, ${o.natureza}, false,
            'reprovada', ${o.etapa_id}, now(), ${o.recebida_em}, false, ${o.fonte}, ${o.dados ? tx.json(o.dados as never) : null}, ${tx.json(reprovados as never)},
            ${o.busca}, ${u.id}, ${o.tipo_nf}, ${o.tipo_nf_motivo}, ${o.id_pa}, false, ${op.visual || null}, ${op.laboratorial || null}, 'pericia', ${notaId},
            ${tx.json(rep as never)})
    returning id`;
  const novo = n.id as number;

  await tx`update notas set itens = ${tx.json(aprovados as never)}, valor = ${valorApr}, itens_reprovados = ${tx.json(rep as never)},
             reprovacao_parcial = ${motivo.slice(0, 1000)}, parcial = true,
             parcial_motivo = ${[motivo, o.parcial && o.parcial_motivo && !String(o.parcial_motivo).startsWith("Itens reprovados") ? o.parcial_motivo : null].filter(Boolean).join("; ").slice(0, 1000)},
             indicacao_reprovacao = null, reprov_visual = null, reprov_laboratorial = null
           where id = ${notaId}`;
  await tx`delete from nota_caixas where nota_id in (${notaId}, ${novo})`;

  await registrarEvento(tx, { nota_id: novo, tipo: "reprovacao", movimento: true, usuario: u, de_nome: "Perícia", para_etapa_id: o.etapa_id, para_status: "reprovada", para_nome: "Reprovada",
    texto: `Reprovação PARCIAL da NF ${o.numero}: estes itens foram reprovados e aguardam a retirada pelo fornecedor: ${descRep}. Valor: R$ ${valorRep.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}. Os demais itens seguem no trâmite (registro nº ${notaId}).${detalhe ? ` ${detalhe}` : ""}` });
  await registrarEvento(tx, { nota_id: notaId, tipo: "reprovacao", usuario: u,
    texto: `Reprovação PARCIAL: ${reprovados.length} item(ns) reprovado(s) foram separados para a NF reprovada parcialmente (registro nº ${novo}, aguardando retirada): ${descRep}. A NF segue no trâmite como NF PARCIAL, com ${aprovados.length} item(ns) aprovado(s) (R$ ${valorApr.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}).${detalhe ? ` ${detalhe}` : ""}` });
  return novo;
}
