import "server-only";
import { sql, type Tx } from "./db";
import type { Usuario } from "./auth";
import { registrarEvento } from "./fluxo";
import { guardar, ler, lerFluxo } from "./arquivos";
import { assinaturasDoPdf, sha256, type Assinatura } from "./assinatura";
import { PDFDocument } from "pdf-lib";
import { getDocumentProxy } from "unpdf";
import { nfComCertificado } from "./pdf-recebimento";
import { camposDeAssinatura, type CampoAssinatura } from "./pdf-assinar";

/** Marcas que o sistema grava nos PDFs que gera (TAV, Check-list): tipo do documento e NF. */
async function marcasDoPdf(bytes: Uint8Array): Promise<{ doc?: string; nota?: number }> {
  try {
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
    const k = pdf.getKeywords() ?? "";
    return { doc: /nf-doc:([\w-]+)/.exec(k)?.[1], nota: Number(/nf-nota:(\d+)/.exec(k)?.[1]) || undefined };
  } catch {
    return {};
  }
}
const TIPO_GERADO: Record<string, string> = { tav: "TAV", checklist: "Check-list da Contagem", "nf-certificado": "Nota fiscal (DANFE)", parecer: "Parecer da Divisão Técnica" };
export const TIPO_NF = "Nota fiscal (DANFE)";

/** O PDF já traz um Certificado de Recebimento de Bens (feito fora do sistema)? */
async function temCertificado(bytes: Uint8Array) {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    for (let i = 1; i <= pdf.numPages; i++) {
      const t = await (await pdf.getPage(i)).getTextContent();
      const txt = t.items.map((x) => ("str" in x ? x.str : "")).join(" ").toUpperCase();
      if (txt.includes("CERTIFICADO DE RECEBIMENTO") || txt.includes("CERTIFICADO DE PRESTAÇÃO DE SERVIÇOS") || txt.includes("CERTIFICADO DE PRESTACAO DE SERVICOS")) return true;
    }
  } catch { /* sem texto legível */ }
  return false;
}

/** Documentos da NF: envio, conferência das assinaturas, download e regras de tramitação. */

/** Tamanho máximo de um documento. Arquivos grandes sobem em partes (a Vercel limita cada requisição a ~4,5 MB). */
export const TAMANHO_MAX = 25 * 1024 * 1024;
/** Tamanho de cada parte no envio em partes. */
export const TAMANHO_PARTE = 3 * 1024 * 1024;
const TIPOS_ARQUIVO: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", xml: "application/xml" };

export type TipoDocumento = { id: number; nome: string; exige_assinatura: boolean; ordem: number; ativo: boolean };
export type Documento = {
  id: number; nota_id: number; tipo_id: number; tipo: string; exige_assinatura: boolean; nome_arquivo: string; mime: string; tamanho: number;
  assinaturas: Assinatura[]; enviado_por: number | null; enviado_por_nome: string | null; criado_em: Date; arquivo_excluido_em: Date | null;
};

export async function tiposDocumento(todos = false) {
  return sql<TipoDocumento[]>`select * from tipos_documento ${todos ? sql`` : sql`where ativo`} order by ordem, nome`;
}

/** Um documento conta como entregue quando não exige assinatura ou tem ao menos uma assinatura íntegra. */
export const valido = (d: { exige_assinatura: boolean; assinaturas: Assinatura[] }) => !d.exige_assinatura || d.assinaturas.some((a) => a.integra);

export async function documentosDaNota(notaId: number) {
  return sql<Documento[]>`
    select d.id, d.nota_id, d.tipo_id, t.nome as tipo, t.exige_assinatura, d.nome_arquivo, d.mime, d.tamanho, d.assinaturas,
           d.enviado_por, d.enviado_por_nome, d.criado_em, d.arquivo_excluido_em
    from documentos d join tipos_documento t on t.id = d.tipo_id
    where d.nota_id = ${notaId} and d.removido_em is null order by t.ordem, d.criado_em`;
}

/** Tipos obrigatórios para a NF sair da etapa e quais ainda faltam. */
/**
 * NF sob medida: o material vai direto ao usuário e só a parte burocrática passa pelo Depósito. TAV, Check-list
 * da Contagem, Relatório e Parecer não são obrigatórios (podem ser anexados, mas não cobram anexo nem assinatura).
 */
const DISPENSADOS_SOB_MEDIDA = [/^TAV$/i, /check-?list/i, /relat[oó]rio/i, /parecer/i, /laudo pericial/i];
export const dispensadoSobMedida = (tipo: string) => DISPENSADOS_SOB_MEDIDA.some((r) => r.test(tipo.trim()));

/**
 * Textos das pendências (os mesmos do pacote final): são a chave das dispensas do administrador geral (tabela pacote_dispensas),
 * feitas durante o trâmite (check-list da NF) ou no pacote final.
 */
export const textoAnexo = (tipo: string, exigeAssinatura: boolean) => `Falta anexar: ${tipo}${exigeAssinatura ? " (assinado)" : ""}.`;
export const textoCampo = (tipo: string, arquivo: string, campos: string) => `${tipo} (${arquivo}): falta assinar ${campos}.`;
export const textoInvalida = (tipo: string, arquivo: string) => `${tipo} (${arquivo}): há assinatura que não confere com o arquivo.`;

/** Campos de assinatura cobertos por um texto de dispensa deste arquivo ("Tipo (arquivo): falta assinar A, B."). */
function camposDaDispensa(texto: string, arquivo: string) {
  const marca = `(${arquivo}): falta assinar `;
  const i = texto.indexOf(marca);
  return i < 0 ? [] : texto.slice(i + marca.length).replace(/\.$/, "").split(", ");
}
export const campoDispensado = (textos: string[], arquivo: string, campo: string) => textos.some((t) => camposDaDispensa(t, arquivo).includes(campo));
export const invalidaDispensada = (textos: string[], arquivo: string) => textos.some((t) => t.includes(`(${arquivo}): há assinatura que não confere`));
export const anexoDispensado = (textos: string[], tipo: string) => textos.includes(textoAnexo(tipo, false)) || textos.includes(textoAnexo(tipo, true));

export async function pendencias(db: Tx | typeof sql, notaId: number, etapaId: number | null) {
  if (!etapaId) return { exigidos: [] as TipoDocumento[], faltando: [] as TipoDocumento[], dispensados: [] as TipoDocumento[] };
  const [nota] = await db`select sob_medida from notas where id = ${notaId}`;
  const exigidos = (await db<TipoDocumento[]>`select t.* from etapa_documentos ed join tipos_documento t on t.id = ed.tipo_id
                                              where ed.etapa_id = ${etapaId} and t.ativo order by t.ordem`)
    .filter((t) => !(nota?.sob_medida && dispensadoSobMedida(t.nome)));
  if (!exigidos.length) return { exigidos, faltando: [], dispensados: [] as TipoDocumento[] };
  const docs = await db<{ tipo_id: number; exige_assinatura: boolean; assinaturas: Assinatura[] }[]>`
    select d.tipo_id, t.exige_assinatura, d.assinaturas from documentos d join tipos_documento t on t.id = d.tipo_id
    where d.nota_id = ${notaId} and d.removido_em is null`;
  const ok = new Set(docs.filter(valido).map((d) => d.tipo_id));
  // documentos cuja obrigatoriedade o administrador geral dispensou nesta NF não impedem o avanço
  const textos = (await db<{ texto: string }[]>`select texto from pacote_dispensas where nota_id = ${notaId}`).map((r) => r.texto);
  const pendentes = exigidos.filter((t) => !ok.has(t.id));
  return { exigidos, faltando: pendentes.filter((t) => !anexoDispensado(textos, t.nome)), dispensados: pendentes.filter((t) => anexoDispensado(textos, t.nome)) };
}

function extensao(nome: string) {
  return (nome.split(".").pop() ?? "").toLowerCase();
}

const resumoAssinaturas = (a: Assinatura[]) =>
  a.length ? ` — assinado por ${[...new Set(a.filter((x) => x.integra).map((x) => `${x.nome} (${x.tipo})`))].join(", ") || "assinatura inválida"}` : " — sem assinatura digital";

/** Guarda o arquivo enviado para a NF e registra no histórico. */
export async function enviarDocumento(u: Usuario, notaId: number, tipoId: number, arquivo: File, opcoes: { semAssinatura?: boolean } = {}) {
  const ext = extensao(arquivo.name);
  const mime = TIPOS_ARQUIVO[ext];
  if (!mime) throw new Error("Envie um arquivo PDF (ou imagem JPG/PNG, ou XML).");
  if (!arquivo.size) throw new Error("O arquivo está vazio.");
  if (arquivo.size > TAMANHO_MAX) throw new Error(`O arquivo tem ${(arquivo.size / 1048576).toFixed(1)} MB; o limite é 25 MB. Reduza o PDF (ex.: “Reduzir tamanho” no leitor de PDF) e envie de novo.`);
  let bytes = new Uint8Array(await arquivo.arrayBuffer());
  if (ext === "pdf" && Buffer.from(bytes.subarray(0, 1024)).toString("latin1").indexOf("%PDF") < 0) throw new Error("O arquivo não é um PDF válido.");
  // Conferência do conteúdo real (assinatura), não só da extensão: arquivo disfarçado com outra extensão é recusado.
  if ((ext === "jpg" || ext === "jpeg") && !(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff))
    throw new Error("O arquivo não é uma imagem JPG válida.");
  if (ext === "png" && ![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b))
    throw new Error("O arquivo não é uma imagem PNG válida.");
  if (ext === "xml") {
    // XML começa com "<" (após BOM e espaços); em UTF-16, o "<" vem acompanhado do byte nulo.
    let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++;
    const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0x3c && bytes[3] === 0x00)
      || (bytes[0] === 0xfe && bytes[1] === 0xff && bytes[2] === 0x00 && bytes[3] === 0x3c);
    if (!utf16 && bytes[i] !== 0x3c) throw new Error("O arquivo não é um XML válido.");
  }
  const marcas = ext === "pdf" ? await marcasDoPdf(bytes) : {};
  if (marcas.nota && marcas.nota !== notaId) {
    const [outra] = await sql`select numero from notas where id = ${marcas.nota}`;
    throw new Error(`Este documento foi gerado para outra NF${outra ? ` (NF ${outra.numero})` : ""}. Confira o arquivo.`);
  }
  if (marcas.doc === "tav-minuta") throw new Error("Este arquivo é uma MINUTA do TAV, só para conferência, e não pode ser anexado. Emita o TAV no sistema (Documentos do Recebimento) e anexe ou assine o TAV emitido.");
  const gerado = marcas.doc ? TIPO_GERADO[marcas.doc] : undefined;
  const [tipo] = tipoId
    ? await sql<TipoDocumento[]>`select * from tipos_documento where id = ${tipoId} and ativo`
    : gerado ? await sql<TipoDocumento[]>`select * from tipos_documento where nome = ${gerado} and ativo` : [];
  if (!tipo) throw new Error(gerado ? `O tipo “${gerado}” não está ativo. Escolha o tipo do documento.` : "Escolha o tipo do documento (só o TAV e o Check-list gerados pelo sistema são reconhecidos sozinhos).");
  if (gerado && tipo.nome !== gerado) throw new Error(`Este arquivo é um ${gerado} gerado pelo sistema, mas foi escolhido o tipo “${tipo.nome}”.`);
  // PDF da NF: acrescenta o Certificado de Recebimento de Bens (com os campos de assinatura), se ainda não tiver
  let certificado = "";
  if (tipo.nome === TIPO_NF && ext === "pdf" && marcas.doc !== "nf-certificado" && !(await temCertificado(bytes))) {
    const [n] = await sql`select numero, recebida_em, tipo_nf from notas where id = ${notaId}`;
    const ano = new Date(n.recebida_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", year: "numeric" });
    // NF de serviço leva o Certificado de Prestação de Serviços; de material, o de Recebimento de Bens
    const servico = n.tipo_nf === "servico";
    const comCert = await nfComCertificado(bytes, { numero_nf: n.numero, ano }, { nota: notaId }, servico ? "servico" : "material");
    if (comCert) { bytes = new Uint8Array(comCert); certificado = ` (${servico ? "Certificado de Prestação de Serviços" : "Certificado de Recebimento de Bens"} acrescentado)`; }
  }
  const hash = sha256(bytes);
  const [repetido] = await sql`select t.nome from documentos d join tipos_documento t on t.id = d.tipo_id where d.nota_id = ${notaId} and d.sha256 = ${hash} and d.removido_em is null`;
  if (repetido) throw new Error(`Este mesmo arquivo já está anexado nesta NF (${repetido.nome}).`);
  const assinaturas = ext === "pdf" ? await assinaturasDoPdf(bytes) : [];
  let campos: CampoAssinatura[] | null = null;
  if (ext === "pdf") try { campos = await camposDeAssinatura(bytes); } catch { campos = []; }
  if (tipo.exige_assinatura && !assinaturas.length && !opcoes.semAssinatura)
    throw new Error(`O documento “${tipo.nome}” precisa estar assinado digitalmente (gov.br ou token). Assine o PDF e envie de novo.`);
  if (tipo.exige_assinatura && assinaturas.length && !assinaturas.some((a) => a.integra))
    throw new Error("A assinatura deste PDF não confere: o arquivo pode ter sido alterado depois de assinado. Assine de novo e envie.");
  const nome = arquivo.name.replace(/[^\w.\- ()À-ÿ]/g, "_").slice(-120);
  const local = await guardar(`notas/${notaId}/${hash.slice(0, 16)}-${nome}`, bytes, mime);
  return sql.begin(async (tx) => {
    const [d] = await tx`insert into documentos (nota_id, tipo_id, nome_arquivo, mime, tamanho, sha256, armazenamento, chave, conteudo, assinaturas, enviado_por, enviado_por_nome, campos)
      values (${notaId}, ${tipo.id}, ${nome}, ${mime}, ${bytes.length}, ${hash}, ${local.armazenamento}, ${local.chave},
              ${local.armazenamento === "banco" ? Buffer.from(bytes) : null}, ${tx.json(assinaturas as never)}, ${u.id}, ${u.nome},
              ${campos ? tx.json(campos as never) : null}) returning id`;
    await registrarEvento(tx, { nota_id: notaId, tipo: "documento", usuario: u, texto: `${tipo.nome} anexado: ${nome}${certificado}${resumoAssinaturas(assinaturas)}` });
    return { id: d.id as number, assinaturas, tipo: tipo.nome };
  });
}

export async function arquivoDoDocumento(id: number) {
  const [d] = await sql`select d.id, d.nota_id, d.nome_arquivo, d.mime, d.armazenamento, d.chave, d.conteudo, d.arquivo_excluido_em
                        from documentos d where d.id = ${id} and d.removido_em is null`;
  if (!d) return null;
  if (d.arquivo_excluido_em) throw new Error("O arquivo deste documento foi excluído do sistema na finalização da NF (está no pacote final baixado pelo Controle).");
  const bytes = d.armazenamento === "banco" ? new Uint8Array(d.conteudo as Buffer) : await ler(d.chave as string);
  return { notaId: d.nota_id as number, nome: d.nome_arquivo as string, mime: d.mime as string, bytes };
}

/** Remove da NF (o arquivo e o registro continuam guardados para auditoria) e registra o motivo no histórico. */
export async function removerDocumento(u: Usuario, id: number, motivo: string) {
  if (!motivo.trim()) throw new Error("Informe o motivo da remoção.");
  return sql.begin(async (tx) => {
    const [d] = await tx`select d.nota_id, d.nome_arquivo, d.enviado_por, t.nome as tipo from documentos d join tipos_documento t on t.id = d.tipo_id
                         where d.id = ${id} and d.removido_em is null for update`;
    if (!d) throw new Error("Documento não encontrado.");
    if (u.papel !== "admin" && d.enviado_por !== u.id) {
      // prioridade de documento aberta para o setor do usuário: pode substituir os documentos pedidos
      const { liberacoesPorPrioridade } = await import("./prioridades");
      const [tp] = await tx`select tipo_id from documentos where id = ${id}`;
      const lib = await liberacoesPorPrioridade(u, d.nota_id as number);
      if (!lib.tipos.includes(tp.tipo_id as number)) throw new Error("Só quem enviou o documento (ou o administrador) pode removê-lo. Com uma prioridade do administrador aberta para o seu setor, os documentos pedidos também podem ser substituídos.");
    }
    await tx`update documentos set removido_em = now(), removido_por_nome = ${u.nome}, motivo_remocao = ${motivo.trim().slice(0, 500)} where id = ${id}`;
    await registrarEvento(tx, { nota_id: d.nota_id, tipo: "documento", usuario: u, texto: `${d.tipo} removido: ${d.nome_arquivo}. Motivo: ${motivo.trim()}` });
    return d.nota_id as number;
  }).then(async (notaId) => {
    // o documento removido não pode mais ser aberto: o arquivo sai do armazenamento
    const { apagarRemovidos } = await import("./limpeza");
    await apagarRemovidos(notaId);
    return notaId;
  });
}

/** Configuração (administrador): tipos e documentos obrigatórios por etapa. */
export async function regrasDocumentos() {
  const [tipos, regras] = await Promise.all([
    tiposDocumento(true),
    sql<{ etapa_id: number; tipo_id: number }[]>`select etapa_id, tipo_id from etapa_documentos`,
  ]);
  return { tipos, regras };
}

export async function usoArmazenamento() {
  const [r] = await sql`select count(*)::int as arquivos, coalesce(sum(tamanho), 0)::bigint as bytes,
                               coalesce(sum(tamanho) filter (where armazenamento = 'banco'), 0)::bigint as no_banco
                        from documentos where arquivo_excluido_em is null`;
  return { arquivos: r.arquivos as number, bytes: Number(r.bytes), noBanco: Number(r.no_banco) };
}

// ------------------------------------------------------------------ check-list geral da NF

/** texto: a chave da pendência para a dispensa do administrador geral (ver textoAnexo / textoCampo / textoInvalida). */
export type ChecklistNF = {
  etapas: { id: number; nome: string; atual: boolean; passada: boolean; itens: { tipo: string; exige_assinatura: boolean; ok: boolean; dispensado: boolean; texto: string }[] }[];
  assinaturas: { id: number; tipo: string; nome: string; faltam: string[]; campos: { nome: string; texto: string }[]; invalida: boolean; textoInvalida: string }[];
  faltamDocumentos: number; faltamAssinaturas: number; sobMedida: boolean; modalidade: ModalidadeSobMedida | null;
  dispensas: DispensaNF[];
};
export type DispensaNF = { id: number; texto: string; motivo: string; por: string; em: Date };

/**
 * Campos de assinatura que deixaram de ser exigidos (TAV e Check-list emitidos antes de terem um só signatário):
 * não contam como assinatura pendente.
 */
const CAMPOS_DISPENSADOS = new Set(["Encarregado Secao Recebimento", "Conferente do Recebimento"]);
export const campoExigido = (c: CampoAssinatura) => !CAMPOS_DISPENSADOS.has(c.nome);

/** "FIEL DE ARMAZENAGEM" → "Fiel de Armazenagem" (rótulos dos campos do certificado vêm em maiúsculas). */
export function nomeDoCampo(c: CampoAssinatura) {
  const r = (c.rotulo || c.nome).trim();
  if (r !== r.toUpperCase()) return r;
  const minusc = new Set(["de", "da", "do", "das", "dos", "e", "pelo", "pela"]);
  return r.toLowerCase().split(/\s+/).map((p, i) => (i && minusc.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
}

/**
 * Check-list geral da NF: os documentos obrigatórios de todas as etapas (o que já foi e o que falta) e,
 * nos documentos anexados, as assinaturas que ainda faltam (campos de assinatura vazios).
 */
/** Pendências dispensadas pelo administrador geral (no trâmite ou no pacote final), por NF. */
async function dispensasDoPacote(ids: number[]) {
  const mapa = new Map<number, string[]>();
  if (!ids.length) return mapa;
  for (const r of await sql<{ nota_id: number; texto: string }[]>`select nota_id, texto from pacote_dispensas where nota_id in ${sql(ids)}`)
    mapa.set(r.nota_id, [...(mapa.get(r.nota_id) ?? []), r.texto]);
  return mapa;
}

export async function checklistDaNota(nota: { id: number; status: string; etapa_id: number | null }): Promise<ChecklistNF> {
  const { etapasAtivas } = await import("./fluxo");
  const [etapas, { tipos, regras }, [sm]] = await Promise.all([etapasAtivas(), regrasDocumentos(), sql`select sob_medida, sm_modalidade, categoria from notas where id = ${nota.id}`]);
  // Mapa de devolução: nenhum documento é obrigatório
  if (sm?.categoria === "mapa") return { etapas: [], assinaturas: [], faltamDocumentos: 0, faltamAssinaturas: 0, sobMedida: false, modalidade: null, dispensas: [] };
  const modalidade = sm?.sob_medida ? ((sm.sm_modalidade as ModalidadeSobMedida | null) ?? null) : null;
  const dispensa = (tipo: string) => !!sm?.sob_medida && dispensadoSobMedida(tipo);
  const docs = await sql<{ id: number; tipo_id: number; tipo: string; nome_arquivo: string; mime: string; exige_assinatura: boolean; assinaturas: Assinatura[]; campos: CampoAssinatura[] | null; arquivo_excluido_em: Date | null }[]>`
    select d.id, d.tipo_id, t.nome as tipo, d.nome_arquivo, d.mime, t.exige_assinatura, d.assinaturas, d.campos, d.arquivo_excluido_em
    from documentos d join tipos_documento t on t.id = d.tipo_id where d.nota_id = ${nota.id} and d.removido_em is null order by t.ordem, d.criado_em`;
  // PDFs enviados antes desta função: lê os campos uma vez e guarda
  for (const d of docs) {
    if (d.campos || d.mime !== "application/pdf" || d.arquivo_excluido_em) continue;
    try {
      const a = await arquivoDoDocumento(d.id);
      d.campos = a ? await camposDeAssinatura(a.bytes) : [];
    } catch { d.campos = []; }
    await sql`update documentos set campos = ${sql.json(d.campos as never)} where id = ${d.id}`;
  }
  const entregues = new Set(docs.filter((d) => valido(d)).map((d) => d.tipo_id));
  const registros = await sql<DispensaNF[]>`select id, texto, motivo, por, em from pacote_dispensas where nota_id = ${nota.id} order by em`;
  const dispensas = registros.map((r) => r.texto);
  const iAtual = etapas.findIndex((e) => e.id === nota.etapa_id);
  const encerrada = nota.status !== "em_tramite" && nota.status !== "reprovada";
  const lista = etapas.map((e, i) => ({
    id: e.id, nome: e.nome, atual: i === iAtual && !encerrada, passada: encerrada || (iAtual >= 0 && i < iAtual),
    itens: regras.filter((r) => r.etapa_id === e.id).map((r) => tipos.find((t) => t.id === r.tipo_id)).filter((t): t is TipoDocumento => !!t && t.ativo && !dispensa(t.nome))
      .sort((a, b) => a.ordem - b.ordem).map((t) => {
        const dispensado = !entregues.has(t.id) && anexoDispensado(dispensas, t.nome);
        return { tipo: t.nome, exige_assinatura: t.exige_assinatura, ok: entregues.has(t.id) || dispensado, dispensado, texto: textoAnexo(t.nome, t.exige_assinatura) };
      }),
  })).filter((e) => e.itens.length);
  // relatório feito e assinado fora do sistema: a Técnica também assina quando a NF chega nela (como na fila)
  const tec = nota.status === "em_tramite" ? await assinantesDaTecnica(etapas) : null;
  const assinaturas = docs.filter((d) => !dispensa(d.tipo)).map((d) => {
    const campos = (d.campos ?? []).filter((c) => !c.assinado && campoExigido(c) && !(d.tipo === TIPO_NF && campoDispensadoNaModalidade(c, modalidade))
      && !campoDispensado(dispensas, d.nome_arquivo, c.rotulo || c.nome)).map((c) => ({ nome: nomeDoCampo(c), texto: textoCampo(d.tipo, d.nome_arquivo, c.rotulo || c.nome) }));
    if (tec && tec.i >= 0 && iAtual >= tec.i && faltaTecnica(d, tec.nomes) && !campoDispensado(dispensas, d.nome_arquivo, tec.etapa))
      campos.push({ nome: tec.etapa, texto: textoCampo(d.tipo, d.nome_arquivo, tec.etapa) });
    return {
      id: d.id, tipo: d.tipo, nome: d.nome_arquivo, faltam: campos.map((c) => c.nome), campos,
      invalida: d.assinaturas.some((a) => !a.integra) && !invalidaDispensada(dispensas, d.nome_arquivo), textoInvalida: textoInvalida(d.tipo, d.nome_arquivo),
    };
  }).filter((d) => d.faltam.length || d.invalida);
  // um documento obrigatório conta uma vez, mesmo exigido em mais de uma etapa
  const faltamTipos = new Set(lista.flatMap((e) => e.itens.filter((x) => !x.ok).map((x) => x.tipo)));
  return { etapas: lista, assinaturas, faltamDocumentos: faltamTipos.size, faltamAssinaturas: assinaturas.reduce((t, d) => t + d.faltam.length, 0), sobMedida: !!sm?.sob_medida, modalidade, dispensas: registros };
}

// ------------------------------------------------------------------ envio em partes (arquivos grandes)

/** Guarda uma parte de um envio. As partes de envios abandonados são apagadas depois de 1 dia. */
export async function guardarParte(u: Usuario, envio: string, parte: number, dados: Uint8Array) {
  if (!/^[0-9a-f-]{36}$/i.test(envio) || !Number.isInteger(parte) || parte < 0 || parte > 20) throw new Error("Envio inválido.");
  if (!dados.length || dados.length > TAMANHO_PARTE + 1024) throw new Error("Parte do arquivo com tamanho inválido.");
  await sql`delete from envios_partes where criado_em < now() - interval '1 day'`;
  await sql`insert into envios_partes (envio, parte, usuario_id, dados) values (${envio}, ${parte}, ${u.id}, ${Buffer.from(dados)})
            on conflict (envio, parte) do update set dados = excluded.dados, criado_em = now()`;
}

/** Junta as partes do envio (na ordem) e apaga as partes. */
export async function montarEnvio(u: Usuario, envio: string, total: number, tamanho: number) {
  const partes = await sql<{ parte: number; dados: Buffer }[]>`
    select parte, dados from envios_partes where envio = ${envio} and usuario_id = ${u.id} order by parte`;
  await sql`delete from envios_partes where envio = ${envio}`;
  if (partes.length !== total || partes.some((p, i) => p.parte !== i)) throw new Error("O arquivo não chegou completo. Envie de novo.");
  const bytes = new Uint8Array(Buffer.concat(partes.map((p) => p.dados)));
  if (bytes.length !== tamanho) throw new Error("O arquivo chegou com tamanho diferente do original. Envie de novo.");
  return bytes;
}

/** Arquivo para download: do R2 em fluxo contínuo (sem carregar tudo na memória), ou do banco. */
export async function fluxoDoDocumento(id: number) {
  const [d] = await sql`select d.nome_arquivo, d.mime, d.armazenamento, d.chave, d.conteudo, d.arquivo_excluido_em, d.tamanho
                        from documentos d where d.id = ${id} and d.removido_em is null`;
  if (!d) return null;
  if (d.arquivo_excluido_em) throw new Error("O arquivo deste documento foi excluído do sistema na finalização da NF (está no pacote final baixado pelo Controle).");
  const corpo = d.armazenamento === "banco" ? new Uint8Array(d.conteudo as Buffer) : await lerFluxo(d.chave as string);
  return { nome: d.nome_arquivo as string, mime: d.mime as string, tamanho: d.tamanho as number, corpo };
}

// ------------------------------------------------------------------ pendências até a etapa atual (fila)

/** Etapa responsável por cada campo de assinatura (pelo nome/rótulo do campo). */
const RESPONSAVEL_CAMPO: [RegExp, RegExp][] = [
  [/pr[eé].?recebimento/i, /pr[eé].?receb/i],
  [/contagem/i, /contagem/i],
  [/divis[aã]o t[eé]cnica/i, /t[eé]cnica/i],
  [/diretor/i, /diretor/i],
  [/perito/i, /per[ií]cia/i],
  [/armazenagem|servidor respons/i, /estocagem|armazen/i],
  [/suprimentos/i, /controle/i],
  [/gestor/i, /abastecimento/i],
];

type EtapaBasica = { id: number; nome: string; setor: string };

export function etapaDoCampo(c: CampoAssinatura, etapas: EtapaBasica[]) {
  const texto = `${c.nome} ${c.rotulo}`;
  const regra = RESPONSAVEL_CAMPO.find(([campo]) => campo.test(texto));
  if (!regra) return -1;
  return etapas.findIndex((e) => regra[1].test(`${e.nome} ${e.setor}`));
}

const NOME_CURTO: Record<string, string> = {
  "Nota fiscal (DANFE)": "NF", "Parecer da Divisão Técnica": "Parecer", "Relatório de ensaio visual": "Relatório", "Check-list da Contagem": "Check-list",
};
const curto = (tipo: string) => NOME_CURTO[tipo] ?? tipo;

/** Quem assina pela Técnica (nome do certificado), para os relatórios assinados fora do sistema. */
async function assinantesDaTecnica(etapas: EtapaBasica[]) {
  const i = etapas.findIndex((e) => /t[eé]cnica/i.test(`${e.nome} ${e.setor}`));
  const nomes = i < 0 ? new Set<string>() : new Set((await sql`
    select distinct u.cert_nome from usuarios u join usuario_etapas ue on ue.usuario_id = u.id
    where ue.etapa_id = ${etapas[i].id} and u.cert_nome is not null`).map((r) => String(r.cert_nome).toUpperCase()));
  return { i, nomes, etapa: i < 0 ? "" : etapas[i].nome };
}
/** Relatório (feito e assinado fora do sistema) ainda sem a assinatura da Técnica? */
function faltaTecnica(d: { tipo: string; assinaturas: Assinatura[] }, tecnicos: Set<string>) {
  if (!/relat[oó]rio/i.test(d.tipo)) return false;
  const validas = d.assinaturas.filter((a) => a.integra);
  return !(tecnicos.size ? validas.some((a) => tecnicos.has(a.nome.toUpperCase())) : validas.length >= 2);
}

export type PendenciaFila = { documentos: string[]; assinaturas: string[] };

/**
 * O que falta até a etapa atual (as obrigações se acumulam): documentos obrigatórios da etapa atual e das anteriores
 * e assinaturas cuja etapa responsável já chegou (ex.: o TAV sem a assinatura do Pré-Recebimento continua aparecendo
 * no Diretor). Relatórios sem campo de assinatura (Word/Adobe) precisam da assinatura da Técnica quando a NF chega lá.
 */
export async function pendenciasAteAgora(notas: { id: number; status: string; etapa_id: number | null; sob_medida?: boolean }[]): Promise<Map<number, PendenciaFila>> {
  const saida = new Map<number, PendenciaFila>();
  const ativas = notas.filter((n) => n.status === "em_tramite" && n.etapa_id);
  if (!ativas.length) return saida;
  const { etapasAtivas } = await import("./fluxo");
  const [etapas, { tipos, regras }] = await Promise.all([etapasAtivas(), regrasDocumentos()]);
  const ids = ativas.map((n) => n.id);
  const docs = await sql<{ id: number; nota_id: number; tipo_id: number; tipo: string; nome_arquivo: string; mime: string; exige_assinatura: boolean; assinaturas: Assinatura[]; campos: CampoAssinatura[] | null; arquivo_excluido_em: Date | null }[]>`
    select d.id, d.nota_id, d.tipo_id, t.nome as tipo, d.nome_arquivo, d.mime, t.exige_assinatura, d.assinaturas, d.campos, d.arquivo_excluido_em
    from documentos d join tipos_documento t on t.id = d.tipo_id where d.nota_id in ${sql(ids)} and d.removido_em is null`;
  const dispensasPacote = await dispensasDoPacote(ids);
  // PDFs antigos sem os campos lidos: lê alguns por vez (os demais nas próximas aberturas da fila)
  let lidos = 0;
  for (const d of docs) {
    if (d.campos || d.mime !== "application/pdf" || d.arquivo_excluido_em || lidos >= 12) continue;
    lidos++;
    try {
      const a = await arquivoDoDocumento(d.id);
      d.campos = a ? await camposDeAssinatura(a.bytes) : [];
    } catch { d.campos = []; }
    await sql`update documentos set campos = ${sql.json(d.campos as never)} where id = ${d.id}`;
  }
  const tec = await assinantesDaTecnica(etapas);

  for (const n of ativas) {
    const iAtual = etapas.findIndex((e) => e.id === n.etapa_id);
    if (iAtual < 0) continue;
    const devidas = new Set(etapas.slice(0, iAtual + 1).map((e) => e.id));
    const dispensa = (tipo: string) => !!n.sob_medida && dispensadoSobMedida(tipo);
    const meus = docs.filter((d) => d.nota_id === n.id && !dispensa(d.tipo));
    const entregues = new Set(meus.filter((d) => valido(d)).map((d) => d.tipo_id));
    const dispensas = dispensasPacote.get(n.id) ?? [];
    for (const t of tipos) if (anexoDispensado(dispensas, t.nome)) entregues.add(t.id); // obrigatoriedade dispensada pelo administrador
    const faltaDocs = [...new Set(regras.filter((r) => devidas.has(r.etapa_id) && !entregues.has(r.tipo_id))
      .map((r) => tipos.find((t) => t.id === r.tipo_id)).filter((t): t is TipoDocumento => !!t && t.ativo && !dispensa(t.nome))
      .sort((a, b) => a.ordem - b.ordem).map((t) => curto(t.nome)))];
    const faltaAss: string[] = [];
    for (const d of meus) {
      if (d.assinaturas.some((a) => !a.integra) && !invalidaDispensada(dispensas, d.nome_arquivo)) faltaAss.push(`assinatura que não confere (${curto(d.tipo)})`);
      // NF sob medida: o certificado segue a ordem própria (quadro de assinaturas no topo da fila)
      const campos = n.sob_medida && d.tipo === TIPO_NF ? [] : d.campos ?? [];
      for (const c of campos) {
        if (c.assinado || !campoExigido(c) || campoDispensado(dispensas, d.nome_arquivo, c.rotulo || c.nome)) continue;
        const i = etapaDoCampo(c, etapas);
        if (i >= 0 && i <= iAtual) faltaAss.push(`${nomeDoCampo(c)} (${curto(d.tipo)})`);
      }
      // relatório (feito e assinado fora do sistema): a Técnica também precisa assinar quando a NF chega nela
      if (tec.i >= 0 && iAtual >= tec.i && faltaTecnica(d, tec.nomes) && !campoDispensado(dispensas, d.nome_arquivo, tec.etapa))
        faltaAss.push(`${tec.etapa} (${curto(d.tipo)})`);
    }
    if (faltaDocs.length || faltaAss.length) saida.set(n.id, { documentos: faltaDocs, assinaturas: [...new Set(faltaAss)] });
  }
  return saida;
}

// ------------------------------------------------------------------ NF sob medida: assinaturas do certificado em ordem

/**
 * Ordem das assinaturas do certificado nas NF sob medida (o material não passa pelas etapas: a NF fica no Controle
 * e o certificado vai de setor em setor): Estocagem → Perícia → Fiel de Suprimentos → Gestor. Serviço: só a Estocagem.
 * Quando a NF chega, o Controle escolhe a modalidade:
 *  - tramitar: o certificado passa por todos, na ordem;
 *  - assinado: o certificado já veio assinado (Estocagem e Perícia); só faltam o Fiel de Suprimentos e o Gestor.
 */
const ORDEM_CERTIFICADO = [/armazenagem|servidor respons/i, /perito/i, /suprimentos/i, /gestor/i];
const posicaoNaOrdem = (c: CampoAssinatura) => ORDEM_CERTIFICADO.findIndex((r) => r.test(`${c.nome} ${c.rotulo}`));
/** Posição do campo na ordem do certificado (Estocagem, Perícia, Fiel de Suprimentos, Gestor); -1 se não é do certificado. */
export const posicaoNoCertificado = (nome: string) => posicaoNaOrdem({ nome, rotulo: "" } as CampoAssinatura);

export type ModalidadeSobMedida = "tramitar" | "assinado";
export const MODALIDADES_SOB_MEDIDA: Record<ModalidadeSobMedida, string> = {
  tramitar: "Tramitar o certificado para assinaturas",
  assinado: "Certificado já assinado (só faltam Fiel de Suprimentos e Gestor)",
};

/** Campo do certificado que não precisa mais ser assinado na modalidade “já assinado” (Estocagem e Perícia). */
export function campoDispensadoNaModalidade(c: CampoAssinatura, modalidade: ModalidadeSobMedida | null) {
  const p = posicaoNaOrdem(c);
  return modalidade === "assinado" && (p === 0 || p === 1);
}

export type FilaAssinaturaSobMedida = {
  notaId: number; numero: string; empresa: string; etapa: string | null; servico: boolean; documentoId: number;
  modalidade: ModalidadeSobMedida | null;
  ordem: { rotulo: string; assinado: boolean; vez: boolean }[]; vez: CampoAssinatura | null;
};

/** Campos do certificado na ordem, com quem é a vez (o primeiro ainda sem assinatura). Sem modalidade, não é a vez de ninguém. */
function ordemDoCertificado(campos: CampoAssinatura[], modalidade: ModalidadeSobMedida | null) {
  const doCert = campos.filter((c) => posicaoNaOrdem(c) >= 0 && !campoDispensadoNaModalidade(c, modalidade))
    .sort((a, b) => posicaoNaOrdem(a) - posicaoNaOrdem(b));
  const vez = modalidade ? doCert.find((c) => !c.assinado) ?? null : null;
  return { vez, ordem: doCert.map((c) => ({ rotulo: nomeDoCampo(c), assinado: c.assinado, vez: c === vez })) };
}

/** NF sob medida em trâmite com o certificado (PDF da NF) e a ordem das assinaturas. */
export async function assinaturasSobMedida(): Promise<FilaAssinaturaSobMedida[]> {
  const docs = await sql<{ id: number; nota_id: number; numero: string; emit_nome: string; tipo_nf: string; sm_modalidade: ModalidadeSobMedida | null; etapa: string | null; campos: CampoAssinatura[] | null; mime: string }[]>`
    select d.id, d.nota_id, n.numero, n.emit_nome, n.tipo_nf, n.sm_modalidade, e.nome as etapa, d.campos, d.mime
    from documentos d join tipos_documento t on t.id = d.tipo_id and t.nome = ${TIPO_NF}
    join notas n on n.id = d.nota_id and n.sob_medida and n.status = 'em_tramite' and n.categoria = 'nf'
    left join etapas e on e.id = n.etapa_id
    where d.removido_em is null and d.arquivo_excluido_em is null and d.mime = 'application/pdf'
    order by n.recebida_em, n.id, d.criado_em desc`;
  const vistos = new Set<number>();
  const saida: FilaAssinaturaSobMedida[] = [];
  for (const d of docs) {
    if (vistos.has(d.nota_id)) continue; // a versão mais recente do PDF da NF
    vistos.add(d.nota_id);
    if (!d.campos) {
      try { const a = await arquivoDoDocumento(d.id); d.campos = a ? await camposDeAssinatura(a.bytes) : []; } catch { d.campos = []; }
      await sql`update documentos set campos = ${sql.json(d.campos as never)} where id = ${d.id}`;
    }
    if (!d.campos.some((c) => posicaoNaOrdem(c) >= 0)) continue; // PDF sem o certificado
    const modalidade = d.sm_modalidade ?? null;
    const { vez, ordem } = ordemDoCertificado(d.campos, modalidade);
    if (modalidade && !ordem.length) continue; // ex.: serviço com o certificado já assinado: nada a assinar
    saida.push({ notaId: d.nota_id, numero: d.numero, empresa: d.emit_nome, etapa: d.etapa, servico: d.tipo_nf === "servico", documentoId: d.id, modalidade, ordem, vez });
  }
  return saida;
}

/** As NF sob medida cuja vez de assinar o certificado é desta etapa. */
export async function sobMedidaParaAssinar(etapaId: number) {
  const { etapasAtivas } = await import("./fluxo");
  const etapas = await etapasAtivas();
  return (await assinaturasSobMedida()).filter((s) => s.vez && etapas[etapaDoCampo(s.vez, etapas)]?.id === etapaId);
}

/** Bloqueia assinar o certificado de uma NF sob medida fora da ordem (Estocagem → Perícia → Fiel de Suprimentos → Gestor). */
export async function ordemSobMedida(documentoId: number, campo: string, campos: CampoAssinatura[]) {
  const [d] = await sql`select n.sob_medida, n.sm_modalidade, t.nome as tipo from documentos d join notas n on n.id = d.nota_id join tipos_documento t on t.id = d.tipo_id where d.id = ${documentoId}`;
  if (!d?.sob_medida || d.tipo !== TIPO_NF) return null;
  const alvo = campos.find((c) => c.nome === campo);
  if (!alvo || posicaoNaOrdem(alvo) < 0) return null;
  const modalidade = (d.sm_modalidade as ModalidadeSobMedida | null) ?? null;
  if (!modalidade) return "NF sob medida: o Controle ainda não escolheu a modalidade do certificado (tramitar para assinaturas ou já assinado). Peça ao Controle para escolher na Minha fila ou na página da NF.";
  if (campoDispensadoNaModalidade(alvo, modalidade)) return null;
  const { vez } = ordemDoCertificado(campos, modalidade);
  if (vez && vez.nome !== alvo.nome) return `NF sob medida: as assinaturas do certificado seguem a ordem ${modalidade === "assinado" ? "Fiel de Suprimentos → Gestor" : "Estocagem → Perícia → Fiel de Suprimentos → Gestor"}. Agora é a vez de ${nomeDoCampo(vez)}.`;
  return null;
}

/** Quem escolhe a modalidade: o administrador geral ou quem atua no Controle. */
export function podeEscolherModalidade(u: Usuario, etapas: EtapaBasica[]) {
  if (u.papel === "admin") return true;
  return u.papel === "interno" && etapas.some((e) => u.etapas.includes(e.id) && /controle/i.test(`${e.nome} ${e.setor}`));
}

export async function definirModalidadeSobMedida(u: Usuario, notaId: number, modalidade: ModalidadeSobMedida) {
  if (!(modalidade in MODALIDADES_SOB_MEDIDA)) throw new Error("Modalidade inválida.");
  const { etapasAtivas } = await import("./fluxo");
  if (!podeEscolherModalidade(u, await etapasAtivas())) throw new Error("Só o Controle ou o administrador escolhem a modalidade.");
  await sql.begin(async (tx) => {
    const [n] = await tx`select sob_medida, sm_modalidade, status from notas where id = ${notaId} for update`;
    if (!n) throw new Error("NF não encontrada.");
    if (!n.sob_medida) throw new Error("A modalidade só se aplica às NF de material sob medida.");
    if (n.status !== "em_tramite") throw new Error("A NF não está em trâmite.");
    if (n.sm_modalidade === modalidade) return;
    await tx`update notas set sm_modalidade = ${modalidade} where id = ${notaId}`;
    await registrarEvento(tx, { nota_id: notaId, tipo: "ajuste", usuario: u,
      texto: `NF sob medida — modalidade do certificado: ${MODALIDADES_SOB_MEDIDA[modalidade]}${n.sm_modalidade ? ` (antes: ${MODALIDADES_SOB_MEDIDA[n.sm_modalidade as ModalidadeSobMedida]})` : ""}` });
  });
}
