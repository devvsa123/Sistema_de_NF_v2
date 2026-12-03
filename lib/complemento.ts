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
export async function faltasDaNota(notaId: number, itensBase?: ItemNF[]): Promise<ItemFalta[]> {
  const [n] = itensBase ? [{ itens: itensBase }] : await sql<{ itens: ItemNF[] | null }[]>`select itens from notas where id = ${notaId}`;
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

/**
 * Itens da entrega da falta, a partir da NF original: as quantidades a menor do último Check-list; sem esse dado
 * (NF antiga, lançada antes desta funcionalidade), todos os itens da NF original, para o TAV e o Check-list registrarem
 * o que de fato chegou. valor = soma da falta (null quando não dá para calcular: fica o valor do próprio registro).
 * itensBase: itens da NF-e acabados de ler (quando a NF original ainda não os tem no sistema).
 */
export async function itensParaComplemento(originalId: number, itensBase?: ItemNF[]) {
  const [o] = await sql<{ itens: ItemNF[] | null }[]>`select itens from notas where id = ${originalId}`;
  const itensOrig = (o?.itens?.length ? o.itens : itensBase) ?? [];
  const faltas = await faltasDaNota(originalId, itensOrig);
  if (faltas.length) {
    const itens: ItemNF[] = faltas.map((f, k) => {
      const it = itensOrig.find((i) => i.n === f.n);
      return { ...(it ?? ({ codigo: "", ncm: "", cfop: "" } as ItemNF)), n: k + 1, descricao: f.descricao, un: f.un, qtd: f.falta, vUnit: f.vUnit, vTotal: Math.round(f.falta * f.vUnit * 100) / 100,
        infAd: [`Falta do item ${f.n} da NF original`, it?.infAd].filter(Boolean).join(" · ") };
    });
    const soma = Math.round(itens.reduce((s, i) => s + i.vTotal, 0) * 100) / 100;
    const desc = faltas.map((f) => `item ${f.n}: ${f.falta.toLocaleString("pt-BR")} ${f.un}`).join("; ");
    return { itens, valor: itensOrig.length ? soma : null, modo: "falta" as const, desc };
  }
  return { itens: itensOrig, valor: null, modo: "inteira" as const, desc: itensOrig.length ? `todos os ${itensOrig.length} itens da NF original (sem Check-list com a falta)` : "" };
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
  const r = await itensParaComplemento(notaId);
  const itens = r.itens;
  const valor = r.valor ?? Number(o.valor);
  const etapa = (await etapasAtivas())[0];
  if (!etapa) throw new Error("Nenhuma etapa configurada no caminho da NF.");
  const descFaltas = r.desc || "sem itens no sistema (anexe a NF)";
  const id = await sql.begin(async (tx) => {
    const [n] = await tx`insert into notas (chave, numero, serie, emit_cnpj, emit_nome, valor, oc, empenho, data_emissao, natureza, sob_medida, status, etapa_id,
                           tem_xml, fonte, dados, itens, busca, criado_por, tipo_nf, tipo_nf_motivo, complemento_de, id_pa)
        values (${o.chave}, ${o.numero}, ${o.serie}, ${o.emit_cnpj}, ${o.emit_nome}, ${valor}, ${o.oc}, ${o.empenho}, ${o.data_emissao}, ${o.natureza}, false,
                'em_tramite', ${etapa.id}, false, ${o.fonte}, ${o.dados ? tx.json(o.dados as never) : null}, ${tx.json(itens as never)}, ${o.busca}, ${u.id},
                ${o.tipo_nf}, ${o.tipo_nf_motivo}, ${notaId}, ${o.id_pa})
        returning id`;
    await registrarEvento(tx, { nota_id: n.id, tipo: "cadastro", movimento: true, de_nome: "Cadastro", para_etapa_id: etapa.id, para_status: "em_tramite", para_nome: etapa.nome, usuario: u,
      texto: `Entrega da falta da NF ${o.numero} (complemento da NF recebida a menor). Itens: ${descFaltas}.${obs.trim() ? ` ${obs.trim()}` : ""}` });
    await registrarEvento(tx, { nota_id: notaId, tipo: "cadastro", usuario: u, texto: `Entrega da falta registrada: novo trâmite da NF ${o.numero} (${descFaltas}).` });
    return n.id as number;
  });
  return { id, aviso: await anexarDanfeDaOriginal(u, id, notaId, o.numero as string) };
}

/** Anexa ao complemento a DANFE gerada do XML da NF original (se ele ainda não tiver o PDF da NF). */
async function anexarDanfeDaOriginal(u: Usuario, id: number, originalId: number, numero: string) {
  const [ja] = await sql`select 1 from documentos d join tipos_documento t on t.id = d.tipo_id where d.nota_id = ${id} and t.nome = ${TIPO_NF} and d.removido_em is null limit 1`;
  if (ja) return "";
  const [x] = await sql`select xml from nota_xml where nota_id = ${originalId} order by 1 desc limit 1`;
  if (!x?.xml) return "A NF original não tem XML: anexe o PDF da NF neste trâmite.";
  try {
    const [t] = await sql`select id from tipos_documento where nome = ${TIPO_NF} and ativo`;
    if (t) await enviarDocumento(u, id, t.id as number, new File([Buffer.from(await danfeDoXml(x.xml as string))], `DANFE NF ${numero} (entrega da falta).pdf`, { type: "application/pdf" }));
    return "";
  } catch (e) { return e instanceof Error ? e.message : "não foi possível anexar a DANFE"; }
}

/**
 * Traz para o complemento os itens (a falta ou, sem ela, todos os itens) e os dados da NF-e da NF original.
 * Usado ao vincular um registro duplicado e pelo botão na página do complemento.
 */
async function preencherComplemento(u: Usuario, id: number) {
  const [c] = await sql`select id, numero, complemento_de, fonte from notas where id = ${id}`;
  if (!c?.complemento_de) throw new Error("Este registro não é uma entrega da falta.");
  const [o] = await sql`select * from notas where id = ${c.complemento_de}`;
  if (!o) throw new Error("NF original não encontrada.");
  const r = await itensParaComplemento(o.id as number);
  if (!r.itens.length) return { modo: "vazio" as const, aviso: "A NF original também não tem os itens no sistema. Envie o XML ou o PDF da DANFE em Cadastrar NF: os dados vão para este registro e para a NF original." };
  await sql.begin(async (tx) => {
    await tx`update notas set itens = ${tx.json(r.itens as never)}, valor = coalesce(${r.valor}, valor),
               dados = coalesce(dados, ${o.dados ? tx.json(o.dados as never) : null}), fonte = coalesce(fonte, ${o.fonte}), chave = coalesce(chave, ${o.chave}),
               serie = coalesce(serie, ${o.serie}), data_emissao = coalesce(data_emissao, ${o.data_emissao}), natureza = coalesce(natureza, ${o.natureza}),
               empenho = coalesce(empenho, ${o.empenho}), oc = coalesce(oc, ${o.oc}), id_pa = coalesce(id_pa, ${o.id_pa}),
               busca = case when fonte is null then coalesce(${o.busca}, busca) else busca end
             where id = ${id}`;
    await registrarEvento(tx, { nota_id: id, tipo: "ajuste", usuario: u,
      texto: `Itens trazidos da NF original (registro nº ${o.id}): ${r.desc}.${r.modo === "inteira" ? " O TAV e o Check-list registram o que de fato chegou." : ""}` });
  });
  return { modo: r.modo, aviso: await anexarDanfeDaOriginal(u, id, o.id as number, o.numero as string) };
}

/** Botão na página do complemento: (re)traz os itens da NF original. */
export async function atualizarItensDoComplemento(u: Usuario, id: number) {
  if (u.papel !== "admin" && !podeCadastrar(u)) throw new Error("Só o administrador geral ou quem cadastra NF.");
  return preencherComplemento(u, id);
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
  return preencherComplemento(u, notaId);
}

/** Outros registros com o mesmo número e empresa (para o aviso de duplicidade e para vincular). */
export async function mesmaNF(notaId: number) {
  return sql<{ id: number; status: string; etapa: string | null; recebida_em: Date; parcial: boolean; complemento_de: number | null; valor: string }[]>`
    select n.id, n.status, e.nome as etapa, n.recebida_em, n.parcial, n.complemento_de, n.valor
    from notas n join notas o on o.id = ${notaId} and o.numero = n.numero and o.emit_cnpj = n.emit_cnpj and n.id <> o.id and n.categoria = 'nf'
    left join etapas e on e.id = n.etapa_id order by n.recebida_em`;
}
