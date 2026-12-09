import "server-only";
import { PDFDocument, PDFName } from "pdf-lib";
import { getDocumentProxy } from "unpdf";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { etapasAtivas, etapasDoUsuario, registrarEvento } from "./fluxo";
import { arquivoDoDocumento, TIPO_NF } from "./documentos";
import { guardar } from "./arquivos";
import { assinaturasDoPdf, sha256, type Assinatura } from "./assinatura";
import { camposDeAssinatura } from "./pdf-assinar";
import { nfComCertificado } from "./pdf-recebimento";
import { NOME_TIPO_NF, type TipoNF } from "./tipo-nf";

/**
 * Acerto do certificado que acompanha o PDF da NF (Controle e administrador geral): troca o modelo
 * (Recebimento de Bens ↔ Prestação de Serviços) ou acrescenta o certificado que faltou. Comum nas NF digitalizadas,
 * cadastradas com o tipo errado. O PDF é refeito (páginas da NF + certificado novo) e substitui o anterior.
 */

export const NOME_CERTIFICADO: Record<TipoNF, string> = { material: "Certificado de Recebimento de Bens", servico: "Certificado de Prestação de Serviços" };

/** Quem acerta o certificado: o administrador geral e quem atua no Controle. */
export async function podeAcertarCertificado(u: Usuario) {
  if (u.papel === "admin") return true;
  return etapasDoUsuario(u, await etapasAtivas()).some((e) => /controle/i.test(`${e.nome} ${e.setor}`));
}

/** Páginas de certificado (pelo título impresso) e o modelo de cada uma. */
async function paginasDeCertificado(bytes: Uint8Array) {
  const achadas: { i: number; tipo: TipoNF }[] = [];
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  for (let i = 1; i <= pdf.numPages; i++) {
    const t = await (await pdf.getPage(i)).getTextContent();
    const txt = t.items.map((x) => ("str" in x ? x.str : "")).join(" ").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
    if (txt.includes("CERTIFICADO DE RECEBIMENTO")) achadas.push({ i: i - 1, tipo: "material" });
    else if (txt.includes("CERTIFICADO DE PRESTACAO DE SERVICOS")) achadas.push({ i: i - 1, tipo: "servico" });
  }
  return { total: pdf.numPages, achadas };
}

/** PDF atual da NF (o mais recente do tipo Nota fiscal). */
async function pdfAtualDaNf(notaId: number) {
  const [d] = await sql<{ id: number; nome_arquivo: string; assinaturas: Assinatura[]; arquivo_excluido_em: Date | null }[]>`
    select d.id, d.nome_arquivo, d.assinaturas, d.arquivo_excluido_em from documentos d join tipos_documento t on t.id = d.tipo_id
    where d.nota_id = ${notaId} and t.nome = ${TIPO_NF} and d.mime = 'application/pdf' and d.removido_em is null order by d.criado_em desc limit 1`;
  return d ?? null;
}

export type SituacaoCertificado = {
  tipoNf: TipoNF; documento: { id: number; nome: string; assinaturas: string[] } | null;
  atual: TipoNF | null; varios: boolean; erro?: string;
};

export async function situacaoCertificado(notaId: number): Promise<SituacaoCertificado> {
  const [n] = await sql`select tipo_nf from notas where id = ${notaId}`;
  if (!n) throw new Error("NF não encontrada.");
  const d = await pdfAtualDaNf(notaId);
  const base: SituacaoCertificado = { tipoNf: n.tipo_nf as TipoNF, documento: null, atual: null, varios: false };
  if (!d) return { ...base, erro: "A NF não tem o PDF da nota anexado." };
  base.documento = { id: d.id, nome: d.nome_arquivo, assinaturas: [...new Set(d.assinaturas.filter((a) => a.integra).map((a) => a.nome))] };
  if (d.arquivo_excluido_em) return { ...base, erro: "O arquivo da NF já foi excluído do sistema." };
  const a = await arquivoDoDocumento(d.id);
  if (!a) return { ...base, erro: "Arquivo da NF não encontrado." };
  const { achadas } = await paginasDeCertificado(a.bytes);
  return { ...base, atual: achadas.at(-1)?.tipo ?? null, varios: achadas.length > 1 };
}

/**
 * Refaz o PDF da NF com o certificado do modelo escolhido: mantém as páginas da NF, tira as páginas de certificado
 * (e as assinaturas digitais, que deixariam de conferir) e acrescenta o certificado novo, com os campos de assinatura.
 * O PDF anterior é removido (fica registrado no histórico) e o tipo da NF passa a ser o do modelo.
 */
export async function acertarCertificado(u: Usuario, notaId: number, tipo: TipoNF, motivo: string) {
  if (!(await podeAcertarCertificado(u))) throw new Error("Só o Controle e o administrador geral acertam o certificado da NF.");
  const m = motivo.trim().slice(0, 300);
  if (m.length < 5) throw new Error("Explique o motivo (vai para o histórico da NF).");
  const [n] = await sql`select id, numero, status, recebida_em, tipo_nf from notas where id = ${notaId}`;
  if (!n) throw new Error("NF não encontrada.");
  if (n.status !== "em_tramite" && n.status !== "reprovada") throw new Error("O certificado só pode ser acertado com a NF em trâmite.");
  const d = await pdfAtualDaNf(notaId);
  if (!d) throw new Error("A NF não tem o PDF da nota anexado. Anexe a NF: o certificado é acrescentado no envio.");
  const arq = await arquivoDoDocumento(d.id);
  if (!arq) throw new Error("Arquivo da NF não encontrado.");

  const { total, achadas } = await paginasDeCertificado(arq.bytes);
  const anterior = achadas.at(-1)?.tipo ?? null;
  const manter = [...Array(total).keys()].filter((i) => !achadas.some((p) => p.i === i));
  if (!manter.length) throw new Error("O PDF anexado só tem o certificado, sem as páginas da NF. Anexe a NF de novo.");

  // páginas da NF num PDF novo, sem as assinaturas (anotações de assinatura e formulário ficam de fora)
  const orig = await PDFDocument.load(arq.bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  for (const i of manter) orig.getPage(i).node.delete(PDFName.of("Annots"));
  const novo = await PDFDocument.create();
  for (const p of await novo.copyPages(orig, manter)) novo.addPage(p);
  const ano = new Date(n.recebida_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", year: "numeric" });
  const comCert = await nfComCertificado(await novo.save({ useObjectStreams: false }), { numero_nf: n.numero, ano }, { nota: notaId }, tipo);
  if (!comCert) throw new Error("Não foi possível montar o PDF da NF com o certificado.");
  const bytes = new Uint8Array(comCert);

  const hash = sha256(bytes);
  const assinaturas = await assinaturasDoPdf(bytes);
  let campos: Awaited<ReturnType<typeof camposDeAssinatura>> = [];
  try { campos = await camposDeAssinatura(bytes); } catch { /* sem campos legíveis */ }
  const local = await guardar(`notas/${notaId}/${hash.slice(0, 16)}-${d.nome_arquivo}`, bytes, "application/pdf");
  const perdidas = [...new Set(d.assinaturas.filter((a) => a.integra).map((a) => a.nome))];
  const de = anterior ? NOME_CERTIFICADO[anterior] : "sem certificado";

  await sql.begin(async (tx) => {
    const [tipoDoc] = await tx`select id from tipos_documento where nome = ${TIPO_NF}`;
    await tx`update documentos set removido_em = now(), removido_por_nome = ${u.nome},
               motivo_remocao = ${`Substituído pelo PDF com o ${NOME_CERTIFICADO[tipo]}. Motivo: ${m}`} where id = ${d.id}`;
    await tx`insert into documentos (nota_id, tipo_id, nome_arquivo, mime, tamanho, sha256, armazenamento, chave, conteudo, assinaturas, enviado_por, enviado_por_nome, campos)
      values (${notaId}, ${tipoDoc.id}, ${d.nome_arquivo}, 'application/pdf', ${bytes.length}, ${hash}, ${local.armazenamento}, ${local.chave},
              ${local.armazenamento === "banco" ? Buffer.from(bytes) : null}, ${tx.json(assinaturas as never)}, ${u.id}, ${u.nome}, ${tx.json(campos as never)})`;
    if (n.tipo_nf !== tipo)
      await tx`update notas set tipo_nf = ${tipo}, tipo_nf_motivo = ${`alterado por ${u.nome} ao acertar o certificado`} where id = ${notaId}`;
    await registrarEvento(tx, { nota_id: notaId, tipo: "documento", usuario: u,
      texto: `Certificado da NF acertado: ${de} → ${NOME_CERTIFICADO[tipo]}`
        + (n.tipo_nf !== tipo ? `; tipo da NF: ${NOME_TIPO_NF[n.tipo_nf as TipoNF]} → ${NOME_TIPO_NF[tipo]}` : "")
        + `. O PDF da NF (${d.nome_arquivo}) foi refeito e substitui o anterior.`
        + (perdidas.length ? ` As assinaturas do PDF anterior (${perdidas.join(", ")}) precisam ser feitas de novo.` : "")
        + ` Motivo: ${m}` });
  });
  // o PDF anterior sai do armazenamento, como numa remoção
  const { apagarRemovidos } = await import("./limpeza");
  await apagarRemovidos(notaId);
  return { de, para: NOME_CERTIFICADO[tipo], perdidas };
}
