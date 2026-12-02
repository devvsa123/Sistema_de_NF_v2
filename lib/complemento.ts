import "server-only";
import { sql } from "./db";
import { podeCadastrar, type Usuario } from "./auth";
import { etapasAtivas, registrarEvento } from "./fluxo";
import { enviarDocumento, TIPO_NF } from "./documentos";
import { danfeDoXml } from "./danfe-xml";
import type { DadosRecebimento } from "./recebimento";
import type { ItemNF } from "./nfe";

/**
 * Entrega da falta: a NF recebida a menor (marcada como Parcial pelo Check-list/TAV) ganha um novo trâmite vinculado
 * (etiqueta "Complemento de falta"), só com as quantidades que faltavam. Assim a mesma NF não é cadastrada duas vezes
 * e o valor não é contado em dobro: o complemento leva o valor da falta.
 */

export type ItemFalta = { n: number; descricao: string; un: string; falta: number; vUnit: number };

/** Itens que faltaram na NF, pelo último Check-list (diferença negativa = recebido a menor). */
export async function faltasDaNota(notaId: number): Promise<ItemFalta[]> {
  const [n] = await sql<{ itens: ItemNF[] | null }[]>`select itens from notas where id = ${notaId}`;
  const [c] = await sql`select dados from docs_recebimento where nota_id = ${notaId} and doc in ('checklist', 'ambos') order by criado_em desc limit 1`;
  const contagem = ((c?.dados as { formulario?: DadosRecebimento } | undefined)?.formulario?.contagem) ?? [];
  const porItem = new Map<number, number>();
  for (const l of contagem) {
    const dif = Number(String(l.diferenca ?? "").replace(",", ".")) || 0;
    if (dif < 0) porItem.set(l.n, (porItem.get(l.n) ?? 0) + Math.abs(dif));
  }
  const itens = n?.itens ?? [];
  return [...porItem.entries()].map(([num, falta]) => {
    const it = itens.find((i) => i.n === num);
    return { n: num, descricao: it?.descricao ?? `Item ${num}`, un: it?.un ?? "", falta, vUnit: it?.vUnit ?? 0 };
  });
}

/** Complementos (entregas da falta) já registrados para a NF. */
export async function complementosDe(notaId: number) {
  return sql<{ id: number; status: string; etapa: string | null; recebida_em: Date; valor: string }[]>`
    select n.id, n.status, e.nome as etapa, n.recebida_em, n.valor from notas n left join etapas e on e.id = n.etapa_id
    where n.complemento_de = ${notaId} order by n.id`;
}

/** Cria o trâmite da entrega da falta a partir da NF original (quem cadastra NF). */
export async function registrarEntregaDaFalta(u: Usuario, notaId: number, obs: string) {
  if (!podeCadastrar(u)) throw new Error("Só quem cadastra NF registra a entrega da falta.");
  const [o] = await sql`select * from notas where id = ${notaId}`;
  if (!o) throw new Error("NF não encontrada.");
  if (o.categoria !== "nf") throw new Error("Só para NF.");
  if (!o.parcial) throw new Error("Esta NF não está marcada como Parcial (recebida a menor). A entrega da falta parte de uma NF Parcial.");
  const [aberto] = await sql`select id from notas where complemento_de = ${notaId} and status in ('em_tramite', 'reprovada', 'aguardando_entrega')`;
  if (aberto) throw new Error("Já existe uma entrega da falta desta NF em trâmite. Abra-a pelo link na página da NF.");
  const faltas = await faltasDaNota(notaId);
  // itens do novo trâmite: o que faltou (o TAV e o Check-list conferem essas quantidades); sem o Check-list, a NF inteira
  const itensOrig = (o.itens as ItemNF[] | null) ?? [];
  const itens: ItemNF[] = faltas.length
    ? faltas.map((f, k) => {
        const it = itensOrig.find((i) => i.n === f.n);
        return { ...(it ?? { codigo: "", ncm: "", cfop: "" } as ItemNF), n: k + 1, descricao: f.descricao, un: f.un, qtd: f.falta, vUnit: f.vUnit, vTotal: Math.round(f.falta * f.vUnit * 100) / 100,
          infAd: [`Falta do item ${f.n} da NF original`, it?.infAd].filter(Boolean).join(" · ") };
      })
    : itensOrig;
  const valor = faltas.length ? Math.round(itens.reduce((s, i) => s + i.vTotal, 0) * 100) / 100 : Number(o.valor);
  const etapa = (await etapasAtivas())[0];
  if (!etapa) throw new Error("Nenhuma etapa configurada no caminho da NF.");
  const descFaltas = faltas.length ? faltas.map((f) => `item ${f.n}: ${f.falta.toLocaleString("pt-BR")} ${f.un}`).join("; ") : "quantidades da NF inteira (sem Check-list com a falta)";
  const id = await sql.begin(async (tx) => {
    const [n] = await tx`insert into notas (chave, numero, serie, emit_cnpj, emit_nome, valor, oc, empenho, data_emissao, natureza, sob_medida, status, etapa_id,
                           tem_xml, fonte, dados, itens, busca, criado_por, tipo_nf, tipo_nf_motivo, complemento_de, id_pa)
        values (${o.chave}, ${o.numero}, ${o.serie}, ${o.emit_cnpj}, ${o.emit_nome}, ${valor}, ${o.oc}, ${o.empenho}, ${o.data_emissao}, ${o.natureza}, false,
                'em_tramite', ${etapa.id}, false, ${o.fonte}, ${o.dados ? tx.json(o.dados as never) : null}, ${tx.json(itens as never)}, ${o.busca}, ${u.id},
                ${o.tipo_nf}, ${o.tipo_nf_motivo}, ${notaId}, ${o.id_pa})
        returning id`;
    await registrarEvento(tx, { nota_id: n.id, tipo: "cadastro", movimento: true, de_nome: "Cadastro", para_etapa_id: etapa.id, para_status: "em_tramite", para_nome: etapa.nome, usuario: u,
      texto: `Entrega da falta da NF ${o.numero} (complemento da NF recebida a menor). Itens: ${descFaltas}.${obs.trim() ? ` ${obs.trim()}` : ""}` });
    await registrarEvento(tx, { nota_id: notaId, tipo: "cadastro", usuario: u, texto: `Entrega da falta registrada: novo trâmite da NF ${o.numero} só com o que faltava (${descFaltas}).` });
    return n.id as number;
  });
  // a NF em PDF para o processo: gerada do XML da NF original, quando houver
  const [x] = await sql`select xml from nota_xml where nota_id = ${notaId} order by 1 desc limit 1`;
  let aviso = "";
  if (x?.xml) {
    try {
      const [t] = await sql`select id from tipos_documento where nome = ${TIPO_NF} and ativo`;
      if (t) await enviarDocumento(u, id, t.id as number, new File([Buffer.from(await danfeDoXml(x.xml as string))], `DANFE NF ${o.numero} (entrega da falta).pdf`, { type: "application/pdf" }));
    } catch (e) { aviso = e instanceof Error ? e.message : "não foi possível anexar a DANFE"; }
  } else aviso = "A NF original não tem XML: anexe o PDF da NF neste novo trâmite.";
  return { id, aviso };
}

/** Administrador: marca uma NF já cadastrada de novo (duplicada) como a entrega da falta de outra. */
export async function vincularComoComplemento(u: Usuario, notaId: number, originalId: number) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral vincula.");
  if (notaId === originalId) throw new Error("Escolha a NF original.");
  const [a, b] = await Promise.all([sql`select numero, emit_cnpj from notas where id = ${notaId}`, sql`select numero, emit_cnpj from notas where id = ${originalId}`]);
  if (!a[0] || !b[0]) throw new Error("NF não encontrada.");
  if (a[0].numero !== b[0].numero || a[0].emit_cnpj !== b[0].emit_cnpj) throw new Error("As duas NF precisam ter o mesmo número e a mesma empresa.");
  await sql.begin(async (tx) => {
    await tx`update notas set complemento_de = ${originalId} where id = ${notaId}`;
    await registrarEvento(tx, { nota_id: notaId, tipo: "ajuste", usuario: u, texto: `Marcada como entrega da falta da NF ${b[0].numero} (registro original nº ${originalId}).` });
    await registrarEvento(tx, { nota_id: originalId, tipo: "ajuste", usuario: u, texto: `Outro registro desta NF (nº ${notaId}) foi marcado como a entrega da falta.` });
  });
}

/** Outros registros com o mesmo número e empresa (para o aviso de duplicidade e para vincular). */
export async function mesmaNF(notaId: number) {
  return sql<{ id: number; status: string; etapa: string | null; recebida_em: Date; parcial: boolean; complemento_de: number | null; valor: string }[]>`
    select n.id, n.status, e.nome as etapa, n.recebida_em, n.parcial, n.complemento_de, n.valor
    from notas n join notas o on o.id = ${notaId} and o.numero = n.numero and o.emit_cnpj = n.emit_cnpj and n.id <> o.id and n.categoria = 'nf'
    left join etapas e on e.id = n.etapa_id order by n.recebida_em`;
}
