import "server-only";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { etapasAtivas, registrarEvento } from "./fluxo";
import { campoExigido, checklistDaNota, etapaDoCampo, nomeDoCampo, regrasDocumentos, valido, campoDispensadoNaModalidade, TIPO_NF, type ModalidadeSobMedida } from "./documentos";
import type { Assinatura } from "./assinatura";
import type { CampoAssinatura } from "./pdf-assinar";

/**
 * Prioridades do administrador geral: numa NF que precisa andar (falta um documento ou uma assinatura, ou é preciso
 * acelerar), o administrador marca o que falta e quem resolve. A NF continua na etapa em que está, como qualquer NF,
 * e o pedido aparece no topo da fila do setor responsável até ser atendido (o sistema confere sozinho) ou cancelado.
 */

export type Prioridade = {
  id: number; nota_id: number; numero: string; empresa: string; nota_etapa: string | null; status: string;
  tipo: "documento" | "assinatura"; etapa_id: number; etapa: string; tipo_documento_id: number | null; tipo_documento: string | null;
  campo: string | null; rotulo: string; observacao: string | null; criado_por_nome: string | null; criado_em: Date;
  resolvido_em: Date | null; resolvido_como: string | null;
};

type DocDaNota = { id: number; nota_id: number; tipo_id: number; exige_assinatura: boolean; assinaturas: Assinatura[]; campos: CampoAssinatura[] | null; criado_em: Date };

/** O pedido já foi atendido? Documento: um válido desse tipo anexado depois do pedido. Assinatura: o campo assinado (ou mais assinaturas que antes). */
function atendida(p: Prioridade & { assinaturas_antes: number }, docs: DocDaNota[]) {
  const doTipo = docs.filter((d) => d.nota_id === p.nota_id && d.tipo_id === p.tipo_documento_id);
  if (p.tipo === "documento") return doTipo.some((d) => valido(d) && new Date(d.criado_em) > new Date(p.criado_em));
  if (p.campo) return doTipo.some((d) => (d.campos ?? []).some((c) => c.nome === p.campo && c.assinado));
  return doTipo.some((d) => d.assinaturas.filter((a) => a.integra).length > p.assinaturas_antes);
}

const SELECT = sql`
  select p.*, n.numero, n.emit_nome as empresa, ne.nome as nota_etapa, n.status, e.nome as etapa, t.nome as tipo_documento
  from prioridades p join notas n on n.id = p.nota_id join etapas e on e.id = p.etapa_id
  left join etapas ne on ne.id = n.etapa_id left join tipos_documento t on t.id = p.tipo_documento_id`;

/** Confere os pedidos abertos (das NF informadas, ou de todas) e fecha os que já foram atendidos. */
async function conferir(notaIds?: number[]) {
  const abertas = await sql<(Prioridade & { assinaturas_antes: number })[]>`
    ${SELECT} where p.resolvido_em is null ${notaIds ? sql`and p.nota_id in ${sql(notaIds.length ? notaIds : [0])}` : sql``} order by p.criado_em`;
  if (!abertas.length) return [];
  const ids = [...new Set(abertas.map((p) => p.nota_id))];
  const docs = await sql<DocDaNota[]>`
    select d.id, d.nota_id, d.tipo_id, t.exige_assinatura, d.assinaturas, d.campos, d.criado_em
    from documentos d join tipos_documento t on t.id = d.tipo_id where d.nota_id in ${sql(ids)} and d.removido_em is null`;
  const restantes: Prioridade[] = [];
  for (const p of abertas) {
    // NF que saiu do trâmite (finalizada, retirada…): o pedido perde o sentido
    const encerrada = p.status !== "em_tramite" && p.status !== "reprovada";
    if (!encerrada && !atendida(p, docs)) { restantes.push(p); continue; }
    const [r] = await sql`update prioridades set resolvido_em = now(), resolvido_como = ${encerrada ? "encerrada" : "feito"}
                          where id = ${p.id} and resolvido_em is null returning id`;
    if (r && !encerrada) await registrarEvento(sql, { nota_id: p.nota_id, tipo: "ajuste", usuario_nome: "Sistema", texto: `Prioridade do administrador atendida: ${p.rotulo} (${p.etapa})` });
  }
  return restantes;
}

/** Pedidos abertos para a fila: de todas as etapas (para os contadores das abas). */
export async function prioridadesAbertas() {
  return (await conferir()).filter((p) => p.status === "em_tramite" || p.status === "reprovada");
}

/** Pedidos da NF (abertos e os últimos atendidos/cancelados). */
export async function prioridadesDaNota(notaId: number) {
  await conferir([notaId]);
  return sql<Prioridade[]>`${SELECT} where p.nota_id = ${notaId} order by p.resolvido_em is not null, p.criado_em desc limit 30`;
}

export type OpcoesPrioridade = {
  etapas: { id: number; nome: string }[];
  etapaAtual: number | null;
  documentos: { tipoId: number; nome: string; falta: boolean; etapaId: number | null }[];
  assinaturas: { chave: string; rotulo: string; etapaId: number | null; semCampo: boolean }[];
};

/** O que o administrador pode marcar como faltando nesta NF: os documentos (os que faltam primeiro) e as assinaturas pendentes. */
export async function opcoesPrioridade(nota: { id: number; status: string; etapa_id: number | null }): Promise<OpcoesPrioridade> {
  const [etapas, { tipos, regras }, check, [n]] = await Promise.all([etapasAtivas(), regrasDocumentos(), checklistDaNota(nota), sql`select sob_medida, sm_modalidade from notas where id = ${nota.id}`]);
  const faltam = new Set(check.etapas.flatMap((e) => e.itens.filter((x) => !x.ok).map((x) => x.tipo)));
  const documentos = tipos.filter((t) => t.ativo).map((t) => ({
    tipoId: t.id, nome: t.nome, falta: faltam.has(t.nome),
    etapaId: regras.find((r) => r.tipo_id === t.id)?.etapa_id ?? null,
  })).sort((a, b) => Number(b.falta) - Number(a.falta));
  const modalidade = n?.sob_medida ? ((n.sm_modalidade as ModalidadeSobMedida | null) ?? null) : null;
  const docs = await sql<{ id: number; tipo: string; nome_arquivo: string; campos: CampoAssinatura[] | null }[]>`
    select d.id, t.nome as tipo, d.nome_arquivo, d.campos from documentos d join tipos_documento t on t.id = d.tipo_id
    where d.nota_id = ${nota.id} and d.removido_em is null and d.arquivo_excluido_em is null order by t.ordem, d.criado_em`;
  const assinaturas: OpcoesPrioridade["assinaturas"] = [];
  for (const d of docs) {
    const vazios = (d.campos ?? []).filter((c) => !c.assinado && campoExigido(c) && !(d.tipo === TIPO_NF && campoDispensadoNaModalidade(c, modalidade)));
    for (const c of vazios) {
      const i = etapaDoCampo(c, etapas);
      assinaturas.push({ chave: `${d.id}|${c.nome}`, rotulo: `${d.tipo} — ${nomeDoCampo(c)}`, etapaId: i >= 0 ? etapas[i].id : null, semCampo: false });
    }
    // documento sem campos de assinatura (ex.: relatório feito no Word): pede uma assinatura a um setor
    if (!(d.campos ?? []).length) assinaturas.push({ chave: `${d.id}|`, rotulo: `${d.tipo} — assinatura no documento (${d.nome_arquivo})`, etapaId: null, semCampo: true });
  }
  return { etapas: etapas.map((e) => ({ id: e.id, nome: e.nome })), etapaAtual: nota.etapa_id, documentos, assinaturas };
}

export async function criarPrioridade(u: Usuario, d: { notaId: number; tipo: "documento" | "assinatura"; etapaId: number; tipoDocumentoId?: number; chave?: string; observacao?: string }) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral marca prioridades.");
  const [n] = await sql`select id, status, categoria from notas where id = ${d.notaId}`;
  if (!n) throw new Error("NF não encontrada.");
  if (n.status !== "em_tramite" && n.status !== "reprovada") throw new Error("A NF não está em trâmite.");
  const etapas = await etapasAtivas();
  const etapa = etapas.find((e) => e.id === Number(d.etapaId));
  if (!etapa) throw new Error("Escolha o setor (etapa) que vai resolver.");
  const obs = String(d.observacao ?? "").trim().slice(0, 500) || null;
  let tipoId: number, campo: string | null = null, rotulo: string, antes = 0;
  if (d.tipo === "documento") {
    const [t] = await sql`select id, nome from tipos_documento where id = ${Number(d.tipoDocumentoId)} and ativo`;
    if (!t) throw new Error("Escolha o documento que falta.");
    tipoId = t.id as number; rotulo = `Anexar ${t.nome}`;
  } else if (d.tipo === "assinatura") {
    const [docId, nomeCampo = ""] = String(d.chave ?? "").split("|");
    const [doc] = await sql<{ id: number; tipo_id: number; tipo: string; assinaturas: Assinatura[]; campos: CampoAssinatura[] | null }[]>`
      select d.id, d.tipo_id, t.nome as tipo, d.assinaturas, d.campos from documentos d join tipos_documento t on t.id = d.tipo_id
      where d.id = ${Number(docId) || 0} and d.nota_id = ${d.notaId} and d.removido_em is null`;
    if (!doc) throw new Error("Escolha a assinatura que falta.");
    tipoId = doc.tipo_id;
    if (nomeCampo) {
      const c = (doc.campos ?? []).find((x) => x.nome === nomeCampo);
      if (!c) throw new Error("Campo de assinatura não encontrado no documento.");
      if (c.assinado) throw new Error("Este campo já está assinado.");
      campo = c.nome; rotulo = `Assinar ${doc.tipo} — ${nomeDoCampo(c)}`;
    } else {
      antes = doc.assinaturas.filter((a) => a.integra).length;
      rotulo = `Assinar ${doc.tipo}`;
    }
  } else throw new Error("Escolha o que falta: documento ou assinatura.");
  const [repetida] = await sql`select id from prioridades where nota_id = ${d.notaId} and resolvido_em is null and tipo = ${d.tipo}
                               and tipo_documento_id = ${tipoId} and coalesce(campo, '') = ${campo ?? ""} and etapa_id = ${etapa.id}`;
  if (repetida) throw new Error("Este pedido já está aberto para esta NF.");
  await sql.begin(async (tx) => {
    await tx`insert into prioridades (nota_id, tipo, etapa_id, tipo_documento_id, campo, rotulo, assinaturas_antes, observacao, criado_por, criado_por_nome)
             values (${d.notaId}, ${d.tipo}, ${etapa.id}, ${tipoId}, ${campo}, ${rotulo}, ${antes}, ${obs}, ${u.id}, ${u.nome})`;
    await registrarEvento(tx, { nota_id: d.notaId, tipo: "ajuste", usuario: u, texto: `Prioridade do administrador: ${rotulo} — ${etapa.nome}${obs ? `. ${obs}` : ""}` });
  });
}

export async function cancelarPrioridade(u: Usuario, id: number) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral cancela prioridades.");
  await sql.begin(async (tx) => {
    const [p] = await tx`update prioridades set resolvido_em = now(), resolvido_como = 'cancelado' where id = ${id} and resolvido_em is null returning nota_id, rotulo`;
    if (!p) throw new Error("Pedido não encontrado ou já encerrado.");
    await registrarEvento(tx, { nota_id: p.nota_id, tipo: "ajuste", usuario: u, texto: `Prioridade do administrador cancelada: ${p.rotulo}` });
  });
  const [p] = await sql`select nota_id from prioridades where id = ${id}`;
  return p?.nota_id as number;
}
