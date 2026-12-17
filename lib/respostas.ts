import "server-only";
import { comoResolver } from "./ajuda-etiquetas";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { configAgendamento, dataBR, podeAnalisarAgendamento, primeiroDiaAgendavel, type Agendamento } from "./agendamento";
import type { ResultadoEtiquetas } from "./gs1";

/** Resposta pronta do atendimento: título, texto-modelo (com {campos}) e palavras-chave para sugerir. */
export type RespostaPronta = { id: number; titulo: string; texto: string; palavras: string; ordem: number; ativo: boolean; atualizado_por: string | null; atualizado_em: Date };
/** O que vai para a conversa: o texto já preenchido com os dados do agendamento. */
export type SugestaoResposta = { id: number; titulo: string; texto: string; palavras: string[] };

/** Campos que podem ser usados nos textos (trocados pelos dados do agendamento aberto). */
export const CAMPOS_RESPOSTA: [string, string][] = [
  ["fornecedor", "nome do fornecedor"], ["nf", "número da NF"], ["codigo", "código do agendamento"], ["oc", "número da OC"],
  ["data_entrega", "data da entrega marcada"], ["horario", "horário da entrega"], ["problemas_etiquetas", "lista de problemas e avisos da verificação automática das etiquetas"], ["como_resolver_etiquetas", "passo a passo para corrigir os problemas das etiquetas"],
  ["antecedencia", "dias úteis de antecedência mínima"], ["primeiro_dia", "primeiro dia que o fornecedor pode agendar hoje"], ["laudo_meses", "validade do laudo (meses)"],
];

export const listarRespostas = (todas = false) =>
  sql<RespostaPronta[]>`select * from respostas_prontas ${todas ? sql`` : sql`where ativo`} order by ordem, titulo`;

async function exigirAtendente(u: Usuario) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Só quem atende os fornecedores (e o administrador geral) mexe nas respostas prontas.");
}

export async function salvarResposta(u: Usuario, d: { id?: number | null; titulo: string; texto: string; palavras: string; ordem?: number | null; ativo: boolean }) {
  await exigirAtendente(u);
  const titulo = d.titulo.trim().slice(0, 120), texto = d.texto.trim().slice(0, 4000);
  if (!titulo || !texto) throw new Error("Informe o título e o texto da resposta.");
  const palavras = d.palavras.split(/[,;\n]/).map((p) => p.trim().toLowerCase()).filter(Boolean).slice(0, 60).join(", ");
  const ordem = Number.isFinite(d.ordem) && d.ordem !== null ? Math.round(d.ordem!) : 0;
  if (d.id) {
    const [r] = await sql`update respostas_prontas set titulo = ${titulo}, texto = ${texto}, palavras = ${palavras}, ordem = ${ordem}, ativo = ${d.ativo},
                            atualizado_por = ${u.nome}, atualizado_em = now() where id = ${d.id} returning id`;
    if (!r) throw new Error("Resposta não encontrada.");
  } else {
    await sql`insert into respostas_prontas (titulo, texto, palavras, ordem, ativo, atualizado_por) values (${titulo}, ${texto}, ${palavras}, ${ordem}, ${d.ativo}, ${u.nome})`;
  }
}

export async function excluirResposta(u: Usuario, id: number) {
  await exigirAtendente(u);
  await sql`delete from respostas_prontas where id = ${id}`;
}

/** Problemas e avisos da última verificação automática das etiquetas, em lista. */
function problemasEtiquetas(v: ResultadoEtiquetas | null | undefined) {
  if (!v) return "(as etiquetas deste agendamento ainda não passaram pela verificação automática)";
  if (!v.erros.length && !v.avisos.length) return "(a verificação automática não apontou problemas nas etiquetas)";
  return [...v.erros.map((e) => `• ${e}`), ...(v.avisos.length ? ["", "Avisos:", ...v.avisos.map((e) => `• ${e}`)] : [])].join("\n");
}

function comoResolverEtiquetas(v: ResultadoEtiquetas | null | undefined) {
  if (!v) return "";
  const { ajudas, causaUnica } = comoResolver(v.erros, v.avisos);
  return [...(causaUnica ? [causaUnica, ""] : []), ...ajudas.flatMap((x, i) => [`${ajudas.length > 1 ? `${i + 1}. ` : ""}${x.titulo}`, ...x.passos.map((p) => `   • ${p}`), ""])].join("\n").trim();
}

/** Respostas ativas, com os {campos} preenchidos pelos dados do agendamento (para sugerir na conversa). */
export async function sugestoesDoAgendamento(a: Agendamento & { arquivos?: { tipo: string; verificacao?: ResultadoEtiquetas | null }[] }): Promise<SugestaoResposta[]> {
  const [lista, cfg] = await Promise.all([listarRespostas(), configAgendamento()]);
  if (!lista.length) return [];
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const valores: Record<string, string> = {
    fornecedor: a.empresa_nome, nf: a.numero_nf, codigo: a.codigo, oc: a.oc ?? "informada na NF",
    data_entrega: a.data ? dataBR(a.data) : "a definir", horario: a.inicio && a.fim ? `${a.inicio}–${a.fim}` : "a definir",
    problemas_etiquetas: problemasEtiquetas(a.arquivos?.find((f) => f.tipo === "etiquetas")?.verificacao),
    como_resolver_etiquetas: comoResolverEtiquetas(a.arquivos?.find((f) => f.tipo === "etiquetas")?.verificacao),
    antecedencia: String(cfg.antecedencia), primeiro_dia: dataBR(await primeiroDiaAgendavel(hoje, cfg.antecedencia)), laudo_meses: String(cfg.laudoMeses),
  };
  return lista.map((r) => ({
    id: r.id, titulo: r.titulo,
    texto: r.texto.replace(/\{(\w+)\}/g, (m, k: string) => valores[k] ?? m),
    palavras: r.palavras.split(",").map((p) => p.trim()).filter(Boolean),
  }));
}
