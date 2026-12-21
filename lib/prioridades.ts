import "server-only";
import { sql, type Tx } from "./db";
import type { Usuario } from "./auth";
import { etapasAtivas, registrarEvento } from "./fluxo";
import { campoExigido, checklistDaNota, etapaDoCampo, nomeDoCampo, posicaoNoCertificado, regrasDocumentos, valido, campoDispensadoNaModalidade, TIPO_NF, type ModalidadeSobMedida } from "./documentos";
import type { Assinatura } from "./assinatura";
import type { CampoAssinatura } from "./pdf-assinar";

/**
 * Prioridades do administrador geral: numa NF que precisa andar (falta um documento ou uma assinatura, ou é preciso
 * acelerar), o administrador marca tudo o que falta (vários documentos e assinaturas, de setores diferentes) e quem resolve
 * cada um. A NF continua na etapa em que está e cada pedido aparece no topo da fila do setor responsável até ser
 * atendido (o sistema confere sozinho) ou cancelado. Enquanto houver pedido aberto, só o administrador tramita a NF.
 */

export type Prioridade = {
  id: number; nota_id: number; numero: string; empresa: string; nota_etapa: string | null; status: string;
  tipo: "documento" | "assinatura"; etapa_id: number; etapa: string; tipo_documento_id: number | null; tipo_documento: string | null;
  campo: string | null; rotulo: string; observacao: string | null; criado_por_nome: string | null; criado_em: Date;
  resolvido_em: Date | null; resolvido_como: string | null;
  aguardando?: string | null; // assinatura que espera outra do mesmo documento (ordem do trâmite)
};

/**
 * Ordem das assinaturas pedidas num mesmo documento: no certificado da NF, a ordem do certificado
 * (Estocagem → Perícia → Fiel de Suprimentos → Gestor); nos demais documentos, a ordem das etapas no trâmite geral
 * (ex.: Parecer: Perito → Encarregado da Técnica → Diretor). Assim ninguém assina antes de quem vem primeiro.
 */
function chaveOrdem(p: { campo: string | null; etapa_id: number; tipo_documento: string | null }, etapas: { id: number }[]) {
  const iEtapa = etapas.findIndex((e) => e.id === p.etapa_id);
  if (p.tipo_documento === TIPO_NF) {
    const k = p.campo ? posicaoNoCertificado(p.campo) : -1;
    return k >= 0 ? k : 10 + iEtapa;
  }
  return iEtapa;
}

/** Marca, entre os pedidos de assinatura abertos, os que esperam a assinatura de quem vem antes no mesmo documento. */
function marcarOrdem(lista: Prioridade[], etapas: { id: number }[]) {
  const ass = lista.filter((p) => p.tipo === "assinatura");
  for (const p of ass) {
    const k = chaveOrdem(p, etapas);
    const antes = ass.filter((q) => q.nota_id === p.nota_id && q.tipo_documento_id === p.tipo_documento_id && chaveOrdem(q, etapas) < k);
    p.aguardando = antes.length ? [...new Set(antes.map((q) => q.etapa))].join(", ") : null;
  }
  return lista;
}

type DocDaNota = { id: number; nota_id: number; tipo_id: number; exige_assinatura: boolean; assinaturas: Assinatura[]; campos: CampoAssinatura[] | null; criado_em: Date };

/** O pedido já foi atendido? Documento: um válido desse tipo anexado depois do pedido. Assinatura: o campo assinado (ou mais assinaturas que antes). */
function atendida(p: Prioridade & { assinaturas_antes: number }, docs: DocDaNota[], doSetor: Map<number, Set<string>>) {
  const doTipo = docs.filter((d) => d.nota_id === p.nota_id && d.tipo_id === p.tipo_documento_id);
  if (p.tipo === "documento") return doTipo.some((d) => valido(d) && new Date(d.criado_em) > new Date(p.criado_em));
  if (p.campo) return doTipo.some((d) => (d.campos ?? []).some((c) => c.nome === p.campo && c.assinado));
  // assinatura fora dos campos: quem atua no setor pedido assinou depois do pedido (pelo nome do certificado);
  // sem certificado conhecido no setor, basta o documento ter mais assinaturas que antes
  const nomes = doSetor.get(p.etapa_id);
  if (nomes?.size) return doTipo.some((d) => d.assinaturas.some((a) => a.integra && nomes.has(a.nome.toUpperCase()) && (!a.quando || new Date(a.quando) > new Date(p.criado_em))));
  return doTipo.some((d) => d.assinaturas.filter((a) => a.integra).length > p.assinaturas_antes);
}

const SELECT = (db: Tx | typeof sql) => db`
  select p.*, n.numero, n.emit_nome as empresa, ne.nome as nota_etapa, n.status, e.nome as etapa, t.nome as tipo_documento
  from prioridades p join notas n on n.id = p.nota_id join etapas e on e.id = p.etapa_id
  left join etapas ne on ne.id = n.etapa_id left join tipos_documento t on t.id = p.tipo_documento_id`;

/** Confere os pedidos abertos (das NF informadas, ou de todas) e fecha os que já foram atendidos. */
async function conferir(notaIds?: number[], db: Tx | typeof sql = sql) {
  const abertas = await db<(Prioridade & { assinaturas_antes: number })[]>`
    ${SELECT(db)} where p.resolvido_em is null ${notaIds ? db`and p.nota_id in ${db(notaIds.length ? notaIds : [0])}` : db``} order by p.criado_em`;
  if (!abertas.length) return [];
  const ids = [...new Set(abertas.map((p) => p.nota_id))];
  const docs = await db<DocDaNota[]>`
    select d.id, d.nota_id, d.tipo_id, t.exige_assinatura, d.assinaturas, d.campos, d.criado_em
    from documentos d join tipos_documento t on t.id = d.tipo_id where d.nota_id in ${db(ids)} and d.removido_em is null`;
  const etapasSemCampo = [...new Set(abertas.filter((p) => p.tipo === "assinatura" && !p.campo).map((p) => p.etapa_id))];
  const doSetor = new Map<number, Set<string>>();
  if (etapasSemCampo.length)
    for (const r of await db`select ue.etapa_id, u.cert_nome from usuario_etapas ue join usuarios u on u.id = ue.usuario_id
                              where ue.etapa_id in ${db(etapasSemCampo)} and u.cert_nome is not null`)
      doSetor.set(r.etapa_id as number, (doSetor.get(r.etapa_id as number) ?? new Set()).add(String(r.cert_nome).toUpperCase()));
  const restantes: Prioridade[] = [];
  for (const p of abertas) {
    // NF que saiu do trâmite (finalizada, retirada…): o pedido perde o sentido
    const encerrada = p.status !== "em_tramite" && p.status !== "reprovada";
    if (!encerrada && !atendida(p, docs, doSetor)) { restantes.push(p); continue; }
    const [r] = await db`update prioridades set resolvido_em = now(), resolvido_como = ${encerrada ? "encerrada" : "feito"}
                          where id = ${p.id} and resolvido_em is null returning id`;
    if (r && !encerrada) await registrarEvento(db, { nota_id: p.nota_id, tipo: "ajuste", usuario_nome: "Sistema", texto: `Prioridade do administrador atendida: ${p.rotulo} (${p.etapa})` });
  }
  return marcarOrdem(restantes, await etapasAtivas(db));
}

/** Pedidos abertos para a fila: de todas as etapas (para os contadores das abas). */
export async function prioridadesAbertas() {
  return (await conferir()).filter((p) => p.status === "em_tramite" || p.status === "reprovada");
}

/** Pedidos da NF (abertos e os últimos atendidos/cancelados). */
export async function prioridadesDaNota(notaId: number) {
  const abertas = await conferir([notaId]);
  const lista = await sql<Prioridade[]>`${SELECT(sql)} where p.nota_id = ${notaId} order by p.resolvido_em is not null, p.criado_em desc limit 30`;
  for (const p of lista) p.aguardando = abertas.find((a) => a.id === p.id)?.aguardando ?? null;
  return lista;
}

export type OpcoesPrioridade = {
  etapas: { id: number; nome: string }[];
  etapaAtual: number | null;
  documentos: { tipoId: number; nome: string; falta: boolean; etapaId: number | null; aberta: boolean }[];
  assinaturas: { chave: string; rotulo: string; etapaId: number | null; semCampo: boolean; aberta: boolean }[];
};

/** O que o administrador pode marcar como faltando nesta NF: os documentos (os que faltam primeiro) e as assinaturas pendentes. */
export async function opcoesPrioridade(nota: { id: number; status: string; etapa_id: number | null }): Promise<OpcoesPrioridade> {
  const [etapas, { tipos, regras }, check, [n], abertas] = await Promise.all([etapasAtivas(), regrasDocumentos(), checklistDaNota(nota),
    sql`select sob_medida, sm_modalidade from notas where id = ${nota.id}`,
    sql<{ tipo: string; tipo_documento_id: number; campo: string | null }[]>`select tipo, tipo_documento_id, campo from prioridades where nota_id = ${nota.id} and resolvido_em is null`]);
  const faltam = new Set(check.etapas.flatMap((e) => e.itens.filter((x) => !x.ok).map((x) => x.tipo)));
  const documentos = tipos.filter((t) => t.ativo).map((t) => ({
    tipoId: t.id, nome: t.nome, falta: faltam.has(t.nome),
    etapaId: regras.find((r) => r.tipo_id === t.id)?.etapa_id ?? null,
    aberta: abertas.some((p) => p.tipo === "documento" && p.tipo_documento_id === t.id),
  })).sort((a, b) => Number(b.falta) - Number(a.falta));
  const modalidade = n?.sob_medida ? ((n.sm_modalidade as ModalidadeSobMedida | null) ?? null) : null;
  const docs = await sql<{ id: number; tipo_id: number; tipo: string; nome_arquivo: string; campos: CampoAssinatura[] | null }[]>`
    select d.id, d.tipo_id, t.nome as tipo, d.nome_arquivo, d.campos from documentos d join tipos_documento t on t.id = d.tipo_id
    where d.nota_id = ${nota.id} and d.removido_em is null and d.arquivo_excluido_em is null order by t.ordem, d.criado_em`;
  const assinaturas: OpcoesPrioridade["assinaturas"] = [];
  for (const d of docs) {
    const vazios = (d.campos ?? []).filter((c) => !c.assinado && campoExigido(c) && !(d.tipo === TIPO_NF && campoDispensadoNaModalidade(c, modalidade)));
    for (const c of vazios) {
      const i = etapaDoCampo(c, etapas);
      assinaturas.push({ chave: `${d.id}|${c.nome}`, rotulo: `${d.tipo} — ${nomeDoCampo(c)}`, etapaId: i >= 0 ? etapas[i].id : null, semCampo: false,
        aberta: abertas.some((p) => p.tipo === "assinatura" && p.tipo_documento_id === d.tipo_id && p.campo === c.nome) });
    }
    // assinatura fora dos campos (ex.: relatório feito no Word, ou o Diretor assinando um relatório): o setor escolhido assina o documento
    const temCampos = !!(d.campos ?? []).length;
    assinaturas.push({ chave: `${d.id}|`, rotulo: `${d.tipo} — ${temCampos ? "outra assinatura no documento" : "assinatura no documento"} (${d.nome_arquivo})`, etapaId: null, semCampo: true, aberta: false });
  }
  return { etapas: etapas.map((e) => ({ id: e.id, nome: e.nome })), etapaAtual: nota.etapa_id, documentos, assinaturas };
}

export type ItemPrioridade = { tipo: "documento" | "assinatura"; etapaId: number; tipoDocumentoId?: number; chave?: string };

/** Marca de uma vez tudo o que falta na NF (documentos e assinaturas, cada um com o setor que resolve). */
export async function criarPrioridades(u: Usuario, notaId: number, itens: ItemPrioridade[], observacao?: string) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral marca prioridades.");
  if (!itens.length) throw new Error("Marque pelo menos um documento ou assinatura que falta.");
  if (itens.length > 40) throw new Error("Pedidos demais de uma vez.");
  const [n] = await sql`select id, status from notas where id = ${notaId}`;
  if (!n) throw new Error("NF não encontrada.");
  if (n.status !== "em_tramite" && n.status !== "reprovada") throw new Error("A NF não está em trâmite.");
  const etapas = await etapasAtivas();
  const obs = String(observacao ?? "").trim().slice(0, 500) || null;
  const [sm] = await sql`select sob_medida, sm_modalidade from notas where id = ${notaId}`;
  const modalidade = sm?.sob_medida ? ((sm.sm_modalidade as ModalidadeSobMedida | null) ?? null) : null;
  type Novo = { tipo: string; etapa: { id: number; nome: string }; tipoId: number; campo: string | null; rotulo: string; antes: number };
  const novos: Novo[] = [];
  const adicionar = async (x: Novo) => {
    const [repetida] = await sql`select id from prioridades where nota_id = ${notaId} and resolvido_em is null and tipo = ${x.tipo}
                                 and tipo_documento_id = ${x.tipoId} and coalesce(campo, '') = ${x.campo ?? ""} and etapa_id = ${x.etapa.id}`;
    if (repetida || novos.some((y) => y.tipo === x.tipo && y.tipoId === x.tipoId && y.campo === x.campo && y.etapa.id === x.etapa.id)) return;
    novos.push(x);
  };
  for (const d of itens) {
    const etapa = etapas.find((e) => e.id === Number(d.etapaId));
    if (!etapa) throw new Error("Escolha o setor (etapa) que vai resolver cada pedido.");
    let tipoId: number, campo: string | null = null, rotulo: string, antes = 0;
    if (d.tipo === "documento") {
      const [t] = await sql`select id, nome from tipos_documento where id = ${Number(d.tipoDocumentoId) || 0} and ativo`;
      if (!t) throw new Error("Documento inválido.");
      tipoId = t.id as number; rotulo = `Anexar ${t.nome}`;
    } else if (d.tipo === "assinatura") {
      const [docId, nomeCampo = ""] = String(d.chave ?? "").split("|");
      const [doc] = await sql<{ id: number; tipo_id: number; tipo: string; assinaturas: Assinatura[]; campos: CampoAssinatura[] | null }[]>`
        select d.id, d.tipo_id, t.nome as tipo, d.assinaturas, d.campos from documentos d join tipos_documento t on t.id = d.tipo_id
        where d.id = ${Number(docId) || 0} and d.nota_id = ${notaId} and d.removido_em is null`;
      if (!doc) throw new Error("Documento da assinatura não encontrado (pode ter sido substituído). Recarregue a página.");
      tipoId = doc.tipo_id;
      if (nomeCampo) {
        const c = (doc.campos ?? []).find((x) => x.nome === nomeCampo);
        if (!c) throw new Error("Campo de assinatura não encontrado no documento.");
        if (c.assinado) throw new Error(`${doc.tipo} — ${nomeDoCampo(c)} já está assinado.`);
        campo = c.nome; rotulo = `Assinar ${doc.tipo} — ${nomeDoCampo(c)}`;
        // a ordem vale também para quem vem antes e ainda não assinou: entra junto no pedido
        const nf = doc.tipo === TIPO_NF;
        const k = nf ? posicaoNoCertificado(c.nome) : etapas.findIndex((e) => e.id === etapa.id);
        for (const x of doc.campos ?? []) {
          if (x === c || x.assinado || !campoExigido(x) || (nf && campoDispensadoNaModalidade(x, modalidade))) continue;
          const i = etapaDoCampo(x, etapas);
          if (i < 0) continue;
          const kx = nf ? posicaoNoCertificado(x.nome) : i;
          if (kx < 0 || kx >= k) continue;
          await adicionar({ tipo: "assinatura", etapa: etapas[i], tipoId: doc.tipo_id, campo: x.nome, rotulo: `Assinar ${doc.tipo} — ${nomeDoCampo(x)}`, antes: 0 });
        }
      } else {
        antes = doc.assinaturas.filter((a) => a.integra).length;
        rotulo = `Assinar ${doc.tipo}`;
      }
    } else throw new Error("Pedido inválido.");
    await adicionar({ tipo: d.tipo, etapa, tipoId, campo, rotulo, antes });
  }
  if (!novos.length) throw new Error("Esses pedidos já estão abertos para esta NF.");
  await sql.begin(async (tx) => {
    for (const x of novos)
      await tx`insert into prioridades (nota_id, tipo, etapa_id, tipo_documento_id, campo, rotulo, assinaturas_antes, observacao, criado_por, criado_por_nome)
               values (${notaId}, ${x.tipo}, ${x.etapa.id}, ${x.tipoId}, ${x.campo}, ${x.rotulo}, ${x.antes}, ${obs}, ${u.id}, ${u.nome})`;
    await registrarEvento(tx, { nota_id: notaId, tipo: "ajuste", usuario: u,
      texto: `Prioridades do administrador (a NF só tramita pelo administrador até serem atendidas): ${novos.map((x) => `${x.rotulo} — ${x.etapa.nome}`).join("; ")}${obs ? `. ${obs}` : ""}` });
  });
  return novos.length;
}

/**
 * Enquanto houver pedido do administrador aberto, o setor atual não tramita a NF (só o administrador geral).
 * Confere antes se os pedidos já foram atendidos.
 */
export async function bloqueioPorPrioridades(u: Usuario, nota: { id: number; numero: string }, db: Tx | typeof sql = sql) {
  if (u.papel === "admin") return null;
  const abertas = await conferir([nota.id], db);
  if (!abertas.length) return null;
  return `NF ${nota.numero}: há pendência(s) marcada(s) pelo administrador geral (${abertas.map((p) => `${p.rotulo} — ${p.etapa}`).join("; ")}). Enquanto não forem resolvidas, só o administrador pode tramitar esta NF.`;
}

/** Quantos pedidos abertos cada NF tem (para marcar na fila). */
export async function prioridadesPorNota(notaIds: number[]) {
  const m = new Map<number, string[]>();
  if (!notaIds.length) return m;
  for (const p of await conferir(notaIds)) m.set(p.nota_id, [...(m.get(p.nota_id) ?? []), `${p.rotulo} — ${p.etapa}`]);
  return m;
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

/**
 * Bloqueia assinar um documento fora da ordem enquanto houver pedido do administrador aberto nele: quem vem antes
 * (no certificado, a ordem do certificado; nos demais, a ordem das etapas) assina primeiro.
 */
export async function ordemPrioridade(documentoId: number, campo: string, campos: CampoAssinatura[]) {
  const [d] = await sql`select d.nota_id, d.tipo_id, t.nome as tipo from documentos d join tipos_documento t on t.id = d.tipo_id where d.id = ${documentoId}`;
  if (!d) return null;
  const abertas = (await conferir([d.nota_id as number])).filter((p) => p.tipo === "assinatura" && p.tipo_documento_id === d.tipo_id);
  if (!abertas.length) return null;
  const etapas = await etapasAtivas();
  const alvo = campos.find((c) => c.nome === campo);
  if (!alvo) return null;
  const pedido = abertas.find((p) => p.campo === alvo.nome);
  const iCampo = etapaDoCampo(alvo, etapas);
  const k = chaveOrdem({ campo: alvo.nome, etapa_id: pedido?.etapa_id ?? etapas[iCampo]?.id ?? -1, tipo_documento: d.tipo as string }, etapas);
  if (k < 0) return null;
  const antes = abertas.filter((p) => chaveOrdem(p, etapas) < k);
  if (!antes.length) return null;
  return `Há pedido prioritário do administrador neste documento e as assinaturas seguem a ordem do trâmite: falta antes ${antes.map((p) => `${p.rotulo.replace(/^Assinar /, "")} (${p.etapa})`).join(", ")}.`;
}

/**
 * Prioridade de documento aberta para um setor do usuário: enquanto ela não for atendida, esse setor volta a poder
 * cuidar dos documentos pedidos mesmo com a NF já em outra etapa — anexar, substituir (remover o anterior) e emitir de
 * novo (ex.: TAV e Check-list no Pré-Recebimento). Valem o tipo pedido e os documentos que a etapa do setor exige.
 */
export async function liberacoesPorPrioridade(u: Usuario, notaId: number): Promise<{ etapas: number[]; tipos: number[]; pedidos: string[] }> {
  if (u.papel !== "interno" || !u.etapas.length) return { etapas: [], tipos: [], pedidos: [] };
  const abertas = (await conferir([notaId])).filter((p) => p.tipo === "documento" && u.etapas.includes(p.etapa_id));
  if (!abertas.length) return { etapas: [], tipos: [], pedidos: [] };
  const etapas = [...new Set(abertas.map((p) => p.etapa_id))];
  const regras = await sql<{ tipo_id: number }[]>`select tipo_id from etapa_documentos where etapa_id in ${sql(etapas)}`;
  const tipos = [...new Set([...abertas.map((p) => p.tipo_documento_id!).filter(Boolean), ...regras.map((r) => r.tipo_id)])];
  return { etapas, tipos, pedidos: abertas.map((p) => `${p.rotulo} (${p.etapa})`) };
}
