import "server-only";
import { randomBytes } from "node:crypto";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { etapasAtivas, registrarEvento } from "./fluxo";
import { guardar, ler } from "./arquivos";
import { sha256 } from "./assinatura";
import { analisarDocumento, cadastrarPorDocumento } from "./notas";
import { enviarDocumento, TAMANHO_MAX, TIPO_NF } from "./documentos";
import { soDigitos } from "./format";
import { conferirChave } from "./nfe-pdf";
import { danfeDoXml } from "./danfe-xml";
import { XMLParser } from "fast-xml-parser";
import { etapaPreRecebimento } from "./recebimento";
import type { ItemNF } from "./nfe";
import { avisarFornecedor, avisarReserva } from "./avisos-email";
import { verificarEtiquetas, type Leitura, type ResultadoEtiquetas } from "./gs1";
import { pisNoTexto } from "./correlacao";

/**
 * Agendamento de entrega dos fornecedores.
 *
 * 1. O fornecedor (perfil Fornecedor) envia o PDF da NF: o sistema lê a DANFE e cria um rascunho com os dados da NF.
 * 2. Completa com o laudo laboratorial (PDF e data de emissão), as etiquetas no padrão GS1 (PDF), os dados da entrega
 *    e escolhe uma janela livre no calendário → "solicitado".
 * 3. O Depósito faz a conferência prévia (NF, laudo dentro do prazo, etiquetas) e confirma a data, pede ajustes ou recusa.
 * 4. No dia, o Pré-Recebimento confirma a chegada: a NF é cadastrada na primeira etapa (Pré Recebimento), com a NF, o laudo
 *    e as etiquetas nos documentos, e segue o trâmite de sempre (TAV, assinaturas…).
 */

export type StatusAgendamento = "rascunho" | "solicitado" | "ajustes" | "confirmado" | "recebido" | "recusado" | "cancelado" | "nao_compareceu";
export const NOME_STATUS_AG: Record<StatusAgendamento, string> = {
  rascunho: "Rascunho (não enviado)",
  solicitado: "Aguardando conferência",
  ajustes: "Ajustes pedidos ao fornecedor",
  confirmado: "Confirmado",
  recebido: "Recebido",
  recusado: "Recusado",
  cancelado: "Cancelado",
  nao_compareceu: "Não compareceu",
};
export const ATIVOS: StatusAgendamento[] = ["solicitado", "ajustes", "confirmado"];
export type TipoArquivo = "nf" | "xml" | "laudo" | "etiquetas";
export const NOME_ARQUIVO: Record<TipoArquivo, string> = { nf: "Nota fiscal (PDF)", xml: "XML da NF-e", laudo: "Laudo laboratorial (PDF)", etiquetas: "Etiquetas GS1 (PDF)" };

/** Declarações do fornecedor ao enviar o agendamento (termos de consentimento). "laudo" só quando a entrega não tem laudo. */
export const TERMOS = {
  oc: "Declaro que esta entrega está de acordo com a Ordem de Compra (OC) e com o Termo de Referência: materiais, especificações e quantidades.",
  caixa: "Declaro que a quantidade de itens por caixa segue a planilha padrão de acondicionamento divulgada no site do COMRJ.",
  gs1: "Declaro que as etiquetas das embalagens foram confeccionadas no padrão GS1.",
  laudo: "Declaro que, conforme o Termo de Referência, os itens desta entrega não exigem laudo laboratorial. Estou ciente de que, se algum item exigir laudo pelo Termo de Referência e ele não for apresentado, o recebimento poderá ser recusado.",
} as const;
export type ChaveTermo = keyof typeof TERMOS;
export const termosExigidos = (semLaudo: boolean): ChaveTermo[] => (semLaudo ? ["oc", "caixa", "gs1", "laudo"] : ["oc", "caixa", "gs1"]);

export type Agendamento = {
  id: number; codigo: string; empresa_cnpj: string; empresa_nome: string; status: StatusAgendamento;
  chave: string | null; numero_nf: string; serie: string | null; valor: string | null; data_emissao: string | null; oc: string | null; processo: string | null;
  primeira_entrega: boolean; itens: ItemNF[] | null; laudo_emissao: string | null; volumes: number | null; peso_kg: string | null; veiculo: string | null;
  contato_nome: string | null; contato_email: string | null; contato_telefone: string | null; obs: string | null;
  data: string | null; janela_id: number | null; inicio: string | null; fim: string | null;
  nf_ok: boolean | null; laudo_ok: boolean | null; etiquetas_ok: boolean | null; motivo: string | null; analisado_em: Date | null; analisado_por: string | null;
  nota_id: number | null; recebido_em: Date | null; recebido_por: string | null; criado_em: Date; atualizado_em: Date;
  sem_laudo: boolean; termos: { chaves: string[]; textos: string[]; em: string } | null;
  ciente_em: Date | null; ciente_por: string | null; // ciência do Depósito na última mensagem do fornecedor (sem resposta)
  mensagens?: number; ultima_do_fornecedor?: boolean | null; // conversa: quantas mensagens e quem falou por último (null: o Depósito deu ciência)
};
/** "2026-12-02" → "02/12/2026". */
export const dataBR = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "—");

export type ArquivoAg = { id: number; agendamento_id: number; tipo: TipoArquivo; nome: string; mime: string; tamanho: number; criado_em: Date; enviado_por: string | null; excluido_em: Date | null; verificacao: ResultadoEtiquetas | null };
export type EventoAg = { id: number; usuario_nome: string | null; fornecedor: boolean; mensagem: boolean; texto: string; criado_em: Date };

// ------------------------------------------------------------------ permissões

/**
 * Atende os fornecedores (confere e confirma os agendamentos e responde as conversas): o administrador geral e quem tiver
 * a marca "Atende fornecedores" no cadastro de usuário.
 */
export async function podeAnalisarAgendamento(u: Usuario) {
  return u.papel === "admin" || (u.papel === "interno" && u.analisa_agendamento);
}

/** Confirma a chegada (cadastra a NF no Pré Recebimento): administrador, Pré-Recebimento e quem cadastra NF. */
export async function podeReceberAgendamento(u: Usuario) {
  if (u.papel === "admin") return true;
  if (u.papel !== "interno") return false;
  if (u.pode_cadastrar || u.analisa_agendamento) return true;
  const pre = etapaPreRecebimento(await etapasAtivas());
  return !!pre && u.etapas.includes(pre.id);
}

/** Quem vê os agendamentos: os internos e a consulta (todos), o fornecedor (os seus). */
function visivel(u: Usuario) {
  return u.papel === "empresa" ? sql`a.empresa_cnpj = ${u.empresa_cnpj ?? "-"}` : sql`true`;
}

// ------------------------------------------------------------------ configuração e calendário

export type ConfigAgendamento = { antecedencia: number; horizonte: number; laudoMeses: number };
export async function configAgendamento(): Promise<ConfigAgendamento> {
  const linhas = await sql<{ chave: string; valor: string }[]>`select chave, valor from config where chave like 'agendamento_%'`;
  const v = (k: string, p: number) => { const n = Number(linhas.find((l) => l.chave === k)?.valor); return Number.isFinite(n) && n >= 0 ? n : p; };
  return { antecedencia: v("agendamento_antecedencia_dias", 2), horizonte: v("agendamento_horizonte_dias", 45), laudoMeses: v("agendamento_laudo_meses", 6) };
}

export type Janela = { id: number; dia_semana: number; inicio: string; fim: string; capacidade: number; ativo: boolean };
export const janelas = () => sql<Janela[]>`select id, dia_semana, to_char(inicio, 'HH24:MI') as inicio, to_char(fim, 'HH24:MI') as fim, capacidade, ativo
                                           from agendamento_janelas order by dia_semana, inicio`;
export const bloqueios = () => sql<{ data: string; motivo: string }[]>`select to_char(data, 'YYYY-MM-DD') as data, motivo from agendamento_bloqueios where data >= current_date - 30 order by data`;

/** Vaga reservada pelo Depósito para um fornecedor (aguardando ele enviar a NF). usada = o fornecedor já agendou no dia. */
export type ReservaDia = { id: number; data: string; janela_id: number; empresa_cnpj: string; empresa_nome: string; exclusivo: boolean; obs: string | null; criado_por: string; usada: boolean };

export type DiaAgenda = {
  data: string; // AAAA-MM-DD
  bloqueio: string | null;
  // dia exclusivo de um fornecedor (reserva "exclusiva"): para os outros fornecedores o dia não tem vagas.
  // Vem preenchido quando o dia é de OUTRO fornecedor (ou, sem fornecedor informado, para o Depósito ver).
  exclusivoDe: string | null;
  reservas: ReservaDia[];
  // capacidade e ocupadas contam FORNECEDORES distintos (cada um entrega quantas NF quiser na sua vaga); nfs = entregas (NF) marcadas;
  // minha = este fornecedor já tem entrega (ou vaga reservada) na janela (pode juntar mais NF nela, mesmo com a janela cheia);
  // reservada = a vaga foi reservada pelo Depósito para este fornecedor e ele ainda não agendou no dia
  // bloqueio = o horário foi bloqueado só nesta data (motivo); ninguém novo agenda nele (livres = 0)
  janelas: { id: number; inicio: string; fim: string; capacidade: number; ocupadas: number; livres: number; nfs: number; minha: boolean; reservada: boolean; bloqueio: string | null }[];
};

const hojeSP = async () => (await sql`select to_char((now() at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') as d`)[0].d as string;
const somaDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Primeiro dia que o fornecedor pode escolher: a antecedência conta em DIAS ÚTEIS inteiros entre hoje e a entrega
 * (sem sábado, domingo e os dias bloqueados no agendamento, como feriados), para o Depósito conferir e o fornecedor corrigir.
 * Ex.: 2 dias úteis, pedido na quinta: sexta e segunda ficam para a conferência; a entrega pode ser a partir de terça.
 */
export async function primeiroDiaAgendavel(hoje: string, antecedencia: number) {
  const bloq = new Set((await sql<{ d: string }[]>`select to_char(data, 'YYYY-MM-DD') as d from agendamento_bloqueios where data > ${hoje}::date and data <= ${hoje}::date + 60`).map((r) => r.d));
  const util = (d: string) => { const w = new Date(`${d}T12:00:00Z`).getUTCDay(); return w !== 0 && w !== 6 && !bloq.has(d); };
  let d = hoje;
  for (let uteis = 0; uteis < Math.max(0, antecedencia); ) { d = somaDias(d, 1); if (util(d)) uteis++; }
  d = somaDias(d, 1); // a entrega é depois dos dias úteis de antecedência
  return d;
}

/** Reservas ativas (não canceladas) entre as datas. */
const reservasEntre = (de: string, ate: string) => sql<Omit<ReservaDia, "usada">[]>`
  select id, to_char(data, 'YYYY-MM-DD') as data, janela_id, empresa_cnpj, empresa_nome, exclusivo, obs, criado_por
  from agendamento_reservas where cancelado_em is null and data between ${de}::date and ${ate}::date order by data, id`;

/**
 * Dias com as janelas e as vagas (entregas solicitadas, com ajustes pedidos ou confirmadas ocupam a vaga; a vaga reservada
 * para um fornecedor também ocupa, até ele agendar no dia).
 */
export async function agenda(de: string, ate: string, ignorar?: number, cnpj?: string | null): Promise<DiaAgenda[]> {
  const [js, bl, ocup, res, bj] = await Promise.all([
    janelas(),
    sql<{ data: string; motivo: string }[]>`select to_char(data, 'YYYY-MM-DD') as data, motivo from agendamento_bloqueios where data between ${de}::date and ${ate}::date`,
    sql<{ data: string; janela_id: number; n: number; empresas: string[] }[]>`
      select to_char(data, 'YYYY-MM-DD') as data, janela_id, count(*)::int as n, array_agg(distinct empresa_cnpj) as empresas from agendamentos
      where status in ('solicitado', 'ajustes', 'confirmado') and data between ${de}::date and ${ate}::date and id <> ${ignorar ?? 0}
      group by 1, 2`,
    reservasEntre(de, ate),
    sql<{ data: string; janela_id: number; motivo: string }[]>`select to_char(data, 'YYYY-MM-DD') as data, janela_id, motivo from agendamento_bloqueios_janela where data between ${de}::date and ${ate}::date`,
  ]);
  const dias: DiaAgenda[] = [];
  for (let d = de; d <= ate; d = somaDias(d, 1)) {
    const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
    const doDia = ocup.filter((x) => x.data === d);
    const agendaramNoDia = new Set(doDia.flatMap((x) => x.empresas));
    const reservas: ReservaDia[] = res.filter((r) => r.data === d).map((r) => ({ ...r, usada: agendaramNoDia.has(r.empresa_cnpj) }));
    const excl = reservas.find((r) => r.exclusivo);
    dias.push({
      data: d,
      bloqueio: bl.find((b) => b.data === d)?.motivo ?? null,
      exclusivoDe: excl && excl.empresa_cnpj !== cnpj ? excl.empresa_nome : null,
      reservas,
      janelas: js.filter((j) => j.ativo && j.dia_semana === semana).map((j) => {
        const o = doDia.find((x) => x.janela_id === j.id);
        const pendentes = reservas.filter((r) => r.janela_id === j.id && !r.usada);
        const empresas = new Set([...(o?.empresas ?? []), ...pendentes.map((r) => r.empresa_cnpj)]);
        const minha = !!cnpj && empresas.has(cnpj);
        const ocupadas = empresas.size;
        // para o fornecedor que já está na janela, a vaga dele não conta como ocupada por outro
        const bloqueio = bj.find((b) => b.data === d && b.janela_id === j.id)?.motivo ?? null;
        const livres = bloqueio ? 0 : minha ? Math.max(1, j.capacidade - ocupadas + 1) : Math.max(0, j.capacidade - ocupadas);
        return { id: j.id, inicio: j.inicio, fim: j.fim, capacidade: j.capacidade, ocupadas, livres, nfs: o?.n ?? 0, minha,
          reservada: !!cnpj && pendentes.some((r) => r.empresa_cnpj === cnpj), bloqueio };
      }),
    });
  }
  return dias;
}

/** Janelas que o fornecedor pode escolher: a partir da antecedência mínima, até o horizonte, sem bloqueio e com vaga. */
export async function vagasParaFornecedor(cnpj: string, ignorar?: number) {
  const cfg = await configAgendamento();
  const hoje = await hojeSP();
  const de = await primeiroDiaAgendavel(hoje, cfg.antecedencia);
  let ate = somaDias(hoje, cfg.horizonte);
  // a vaga reservada pelo Depósito vale mesmo dentro da antecedência mínima ou além do horizonte, e vale para TODAS as NF
  // do fornecedor naquele dia (depois de agendar a primeira, ele continua podendo juntar outras NF na mesma reserva)
  const minhas = await sql<{ data: string; janela_id: number }[]>`
    select to_char(data, 'YYYY-MM-DD') as data, janela_id from agendamento_reservas
    where cancelado_em is null and empresa_cnpj = ${cnpj} and data >= ${hoje}::date`;
  const reservados = new Set(minhas.map((r) => r.data));
  let inicio = de;
  for (const r of minhas) { if (r.data < inicio) inicio = r.data; if (r.data > ate) ate = r.data; }
  return (await agenda(inicio, ate, ignorar, cnpj))
    .filter((d) => (d.data >= de || reservados.has(d.data)) && !d.bloqueio && !d.exclusivoDe && d.janelas.some((j) => j.livres > 0))
    .map((d) => ({
      ...d, reservas: [],
      janelas: d.janelas.filter((j) => !j.bloqueio)
        .map((j) => ({ ...j, reservada: j.reservada || minhas.some((r) => r.data === d.data && r.janela_id === j.id) })),
    })); // o fornecedor não recebe os dados das reservas (quem reservou, observação, outras empresas)
}

/** O que o fornecedor sabe da reserva: só o dia e o horário (nunca quem reservou nem a observação interna). */
export type ReservaFornecedor = { id: number; data: string; janela_id: number; inicio: string; fim: string; criado_em: Date };
/** Vagas reservadas para o fornecedor, de hoje em diante, que ele ainda não usou (não agendou no dia). */
export async function reservasDoFornecedor(cnpj: string): Promise<ReservaFornecedor[]> {
  const hoje = await hojeSP();
  return sql<ReservaFornecedor[]>`
    select r.id, to_char(r.data, 'YYYY-MM-DD') as data, r.janela_id, r.criado_em,
           to_char(j.inicio, 'HH24:MI') as inicio, to_char(j.fim, 'HH24:MI') as fim
    from agendamento_reservas r join agendamento_janelas j on j.id = r.janela_id
    where r.cancelado_em is null and r.empresa_cnpj = ${cnpj} and r.data >= ${hoje}::date
      and not exists (select 1 from agendamentos a where a.empresa_cnpj = r.empresa_cnpj and a.data = r.data and a.status in ('solicitado', 'ajustes', 'confirmado'))
    order by r.data, j.inicio`;
}

/** Para o Depósito: todas as janelas de hoje até o horizonte (pode encaixar acima da capacidade). */
export async function agendaDoDeposito(ignorar?: number, cnpj?: string | null) {
  const cfg = await configAgendamento();
  const hoje = await hojeSP();
  return agenda(hoje, somaDias(hoje, cfg.horizonte), ignorar, cnpj);
}

async function conferirVaga(data: string, janelaId: number, ignorar: number | null, interno: boolean, cnpj: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error("Escolha a data da entrega.");
  const cfg = await configAgendamento();
  const hoje = await hojeSP();
  const [reserva] = await sql`select 1 from agendamento_reservas where cancelado_em is null and empresa_cnpj = ${cnpj} and data = ${data}::date limit 1`;
  if (!interno) {
    if (reserva) { if (data < hoje) throw new Error("A data não pode ser no passado."); }
    else {
      const primeiro = await primeiroDiaAgendavel(hoje, cfg.antecedencia);
      if (data < primeiro) throw new Error(`A entrega precisa ser agendada com pelo menos ${cfg.antecedencia} dia(s) útil(eis) de antecedência, para o Depósito conferir os documentos: escolha a partir de ${dataBR(primeiro)}.`);
      if (data > somaDias(hoje, cfg.horizonte)) throw new Error(`Só é possível agendar até ${cfg.horizonte} dias à frente.`);
    }
  } else if (data < hoje) throw new Error("A data não pode ser no passado.");
  const [dia] = await agenda(data, data, ignorar ?? undefined, cnpj);
  if (dia.bloqueio) throw new Error(`Não há recebimento em ${data.split("-").reverse().join("/")}: ${dia.bloqueio}.`);
  if (dia.exclusivoDe && !interno) throw new Error(`O dia ${data.split("-").reverse().join("/")} está reservado pelo Depósito para outra entrega. Escolha outro dia.`);
  const j = dia.janelas.find((x) => x.id === Number(janelaId));
  if (!j) throw new Error("Escolha um horário de entrega válido para o dia.");
  if (j.bloqueio && !interno) throw new Error(`Não há recebimento neste horário em ${data.split("-").reverse().join("/")}. Escolha outro dia ou horário.`);
  if (j.livres <= 0 && !interno) throw new Error("Este horário acabou de ser preenchido. Escolha outro dia ou horário.");
  return j;
}

// ------------------------------------------------------------------ consultas

// datas puras como texto AAAA-MM-DD (sem fuso: um Date à meia-noite UTC apareceria como o dia anterior no Brasil)
/** A conversa espera resposta do Depósito: a última mensagem é do fornecedor e ninguém deu ciência depois dela. */
const aguardaResposta = () => sql`coalesce((select m.fornecedor and m.criado_em > coalesce(a.ciente_em, '-infinity') from agendamento_eventos m
  where m.agendamento_id = a.id and m.mensagem order by m.criado_em desc, m.id desc limit 1), false)`;

const COLS = sql`a.*, to_char(a.inicio, 'HH24:MI') as inicio, to_char(a.fim, 'HH24:MI') as fim, to_char(a.data, 'YYYY-MM-DD') as data,
  to_char(a.data_emissao, 'YYYY-MM-DD') as data_emissao, to_char(a.laudo_emissao, 'YYYY-MM-DD') as laudo_emissao`;

export async function listarAgendamentos(u: Usuario, f: { status?: string; de?: string; ate?: string; q?: string } = {}) {
  // rascunho: só quem criou vê; o Depósito vê também os rascunhos em que o fornecedor mandou mensagem
  const c = [visivel(u), sql`a.status <> 'rascunho' or a.criado_por = ${u.id}
    or exists (select 1 from agendamento_eventos m where m.agendamento_id = a.id and m.mensagem)`];
  if (f.status === "ativos") c.push(sql`a.status in ('solicitado', 'ajustes', 'confirmado')`);
  else if (f.status && f.status in NOME_STATUS_AG) c.push(sql`a.status = ${f.status}`);
  if (f.de && /^\d{4}-\d{2}-\d{2}$/.test(f.de)) c.push(sql`a.data >= ${f.de}::date`);
  if (f.ate && /^\d{4}-\d{2}-\d{2}$/.test(f.ate)) c.push(sql`a.data <= ${f.ate}::date`);
  for (const t of (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4)) {
    const like = `%${t.replace(/[\\%_]/g, "\\$&")}%`;
    c.push(sql`(lower(a.empresa_nome) like ${like} or a.numero_nf like ${like} or coalesce(a.oc, '') like ${like} or lower(a.codigo) like ${like} or a.empresa_cnpj like ${like})`);
  }
  const onde = c.map((x) => sql`(${x})`).reduce((a, b) => sql`${a} and ${b}`);
  return sql<Agendamento[]>`select ${COLS},
      (select count(*)::int from agendamento_eventos m where m.agendamento_id = a.id and m.mensagem) as mensagens,
      (select case when m.fornecedor and m.criado_em <= coalesce(a.ciente_em, '-infinity') then null else m.fornecedor end
         from agendamento_eventos m where m.agendamento_id = a.id and m.mensagem order by m.criado_em desc, m.id desc limit 1) as ultima_do_fornecedor
    from agendamentos a where ${onde}
    order by case a.status when 'solicitado' then 0 when 'ajustes' then 1 when 'confirmado' then 2 when 'rascunho' then 3 else 4 end,
             a.data nulls last, a.inicio, a.id desc limit 500`;
}

export async function obterAgendamento(u: Usuario, id: number) {
  const [a] = await sql<Agendamento[]>`select ${COLS} from agendamentos a where a.id = ${id} and ${visivel(u)}`;
  if (!a) return null;
  if (a.status === "rascunho" && u.papel === "empresa" && a.empresa_cnpj !== u.empresa_cnpj) return null;
  const [arquivos, eventos] = await Promise.all([
    sql<ArquivoAg[]>`select id, agendamento_id, tipo, nome, mime, tamanho, criado_em, enviado_por, excluido_em, verificacao from agendamento_arquivos where agendamento_id = ${id} and substituido_em is null order by tipo`,
    sql<EventoAg[]>`select id, usuario_nome, fornecedor, mensagem, texto, criado_em from agendamento_eventos where agendamento_id = ${id} order by criado_em desc, id desc`,
  ]);
  return { ...a, arquivos, eventos };
}

/** Arquivo do agendamento (para ver/baixar), conferindo quem pede. */
export async function arquivoDoAgendamento(u: Usuario, arquivoId: number) {
  const [r] = await sql`select f.nome, f.mime, f.armazenamento, f.chave, f.conteudo, f.excluido_em, a.empresa_cnpj from agendamento_arquivos f join agendamentos a on a.id = f.agendamento_id where f.id = ${arquivoId}`;
  if (!r || r.excluido_em) return null;
  if (u.papel === "empresa" && r.empresa_cnpj !== u.empresa_cnpj) return null;
  const bytes = r.armazenamento === "banco" ? new Uint8Array(r.conteudo as Buffer) : await ler(r.chave as string);
  return { nome: r.nome as string, mime: r.mime as string, bytes };
}

export async function contarPendentes() {
  const [r] = await sql`select count(*) filter (where status = 'solicitado')::int as analisar,
                               count(*) filter (where status = 'confirmado' and data <= (now() at time zone 'America/Sao_Paulo')::date)::int as chegadas,
                               count(*) filter (where ${aguardaResposta()})::int as responder
                        from agendamentos a`;
  return { analisar: r.analisar as number, chegadas: r.chegadas as number, responder: r.responder as number };
}

/** Etapa "Agendadas" da Minha fila: entregas confirmadas que ainda não chegaram, por dia de entrega (as atrasadas primeiro). */
export type EntregaAgendada = Agendamento & { caixas_etiqueta: number | null; etiquetas_verificadas: boolean | null; emit_nome: string | null };
export async function entregasAgendadas() {
  return sql<EntregaAgendada[]>`select ${COLS},
      (select (select count(*) from jsonb_array_elements(x.verificacao->'etiquetas') e where e->>'tipo' = 'logistica')::int
         from agendamento_arquivos x where x.agendamento_id = a.id and x.tipo = 'etiquetas' and x.substituido_em is null and x.verificacao is not null limit 1) as caixas_etiqueta,
      (select (x.verificacao->>'ok')::boolean from agendamento_arquivos x where x.agendamento_id = a.id and x.tipo = 'etiquetas' and x.substituido_em is null limit 1) as etiquetas_verificadas,
      n.emit_nome
    from agendamentos a left join notas n on n.id = a.nota_id
    where a.status = 'confirmado' and a.data is not null
    order by a.data, a.inicio, a.empresa_nome, a.id`;
}

// ------------------------------------------------------------------ escrita

async function evento(db: typeof sql, agendamentoId: number, u: Usuario | null, texto: string) {
  await db`insert into agendamento_eventos (agendamento_id, usuario_nome, fornecedor, texto)
           values (${agendamentoId}, ${u?.nome ?? "Sistema"}, ${u?.papel === "empresa"}, ${texto})`;
}

const novoCodigo = () => randomBytes(4).toString("hex").toUpperCase().slice(0, 6);

async function guardarArquivo(u: Usuario, agendamentoId: number, tipo: TipoArquivo, nome: string, bytes: Uint8Array, verificacao: ResultadoEtiquetas | null = null) {
  await guardarArquivos(u, agendamentoId, tipo, [{ nome, bytes }], verificacao);
}

/** Guarda um ou mais PDFs do mesmo tipo: substituem os anteriores (o laudo pode vir em vários PDFs, as etiquetas também). */
async function guardarArquivos(u: Usuario, agendamentoId: number, tipo: TipoArquivo, lista: { nome: string; bytes: Uint8Array }[], verificacao: ResultadoEtiquetas | null = null) {
  if (!lista.length) throw new Error("Escolha o arquivo.");
  if (lista.length > 20) throw new Error("Envie no máximo 20 arquivos de cada vez.");
  const xml = tipo === "xml";
  const prontos: { limpo: string; hash: string; tamanho: number; local: Awaited<ReturnType<typeof guardar>>; bytes: Uint8Array }[] = [];
  for (const { nome, bytes } of lista) {
    if (!bytes.length) throw new Error(`${NOME_ARQUIVO[tipo]}: o arquivo ${nome} está vazio.`);
    if (bytes.length > TAMANHO_MAX) throw new Error(`${NOME_ARQUIVO[tipo]}: o arquivo ${nome} tem ${(bytes.length / 1048576).toFixed(1)} MB; o limite é ${TAMANHO_MAX / 1048576} MB.`);
    if (!xml && Buffer.from(bytes.subarray(0, 1024)).toString("latin1").indexOf("%PDF") < 0) throw new Error(`${NOME_ARQUIVO[tipo]}: envie arquivos PDF (${nome} não é PDF; se forem imagens, junte num PDF).`);
  }
  for (const { nome, bytes } of lista) {
    const hash = sha256(bytes);
    const ext = xml ? "xml" : "pdf", mime = xml ? "application/xml" : "application/pdf";
    const limpo = nome.replace(/[^\w.\- ()À-ÿ]/g, "_").slice(-120) || `${tipo}.${ext}`;
    prontos.push({ limpo, hash, tamanho: bytes.length, bytes, local: await guardar(`agendamentos/${agendamentoId}/${tipo}-${hash.slice(0, 12)}.${ext}`, bytes, mime) });
  }
  const mime = xml ? "application/xml" : "application/pdf";
  await sql.begin(async (tx) => {
    await tx`update agendamento_arquivos set substituido_em = now() where agendamento_id = ${agendamentoId} and tipo = ${tipo} and substituido_em is null`;
    for (const f of prontos)
      await tx`insert into agendamento_arquivos (agendamento_id, tipo, nome, mime, tamanho, sha256, armazenamento, chave, conteudo, enviado_por, verificacao)
               values (${agendamentoId}, ${tipo}, ${f.limpo}, ${mime}, ${f.tamanho}, ${f.hash}, ${f.local.armazenamento}, ${f.local.chave},
                       ${f.local.armazenamento === "banco" ? Buffer.from(f.bytes) : null}, ${u.nome}, ${verificacao ? tx.json(verificacao as never) : null})`;
    const nomes = prontos.map((f) => f.limpo).join(", ");
    await evento(tx as never, agendamentoId, u, `${NOME_ARQUIVO[tipo]} enviado${prontos.length > 1 ? `s (${prontos.length} arquivos)` : ""}: ${nomes}${verificacao ? ` (verificação automática: ${verificacao.resumo})` : ""}`);
  });
}

/** É um XML? (pelo conteúdo, não pelo nome do arquivo) */
const ehXml = (bytes: Uint8Array) => /^\s*(\uFEFF)?\s*</.test(Buffer.from(bytes.subarray(0, 200)).toString("utf8"));

/**
 * XML da NF-e enviado pelo fornecedor: precisa ser o XML AUTORIZADO (com o protocolo da SEFAZ, situação 100),
 * de produção, modelo 55, com a chave válida e igual à do protocolo. É a forma mais segura: os dados vêm da própria NF-e.
 */
export function conferirXmlAutorizado(xml: string) {
  const raiz = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", parseTagValue: false, removeNSPrefix: true }).parse(xml) as Record<string, Record<string, Record<string, Record<string, unknown>>>>;
  const proc = raiz.nfeProc;
  if (!proc) {
    if (raiz.NFe) throw new Error("Este XML ainda não tem a autorização da SEFAZ (falta o protocolo). Envie o XML autorizado, que o seu sistema emissor gera depois da autorização (geralmente com “-procNFe” ou “-nfe” no nome).");
    throw new Error("O arquivo não é o XML de uma NF-e.");
  }
  const prot = proc.protNFe?.infProt ?? {};
  const inf = proc.NFe?.infNFe ?? {};
  const chaveNFe = String(inf["@_Id"] ?? "").replace(/\D/g, "");
  const ide = (inf.ide ?? {}) as Record<string, unknown>;
  if (String(prot.cStat ?? "") !== "100") throw new Error(`A NF-e não está autorizada pela SEFAZ (situação ${prot.cStat ?? "sem protocolo"}${prot.xMotivo ? `: ${prot.xMotivo}` : ""}).`);
  if (String(prot.tpAmb ?? "1") !== "1" || String(ide.tpAmb ?? "1") !== "1") throw new Error("Este XML é de homologação (ambiente de testes da SEFAZ), não tem valor fiscal.");
  if (String(ide.mod ?? "") !== "55") throw new Error("O XML não é de uma NF-e (modelo 55).");
  if (!conferirChave(chaveNFe)) throw new Error("A chave de acesso do XML é inválida.");
  if (String(prot.chNFe ?? "").replace(/\D/g, "") !== chaveNFe) throw new Error("A chave do protocolo de autorização não confere com a chave da NF-e.");
}

/**
 * Passo 1: o fornecedor envia o XML da NF-e (recomendado) ou o PDF da DANFE; o sistema lê os dados e cria o rascunho.
 * Com o XML, a DANFE em PDF é gerada a partir dele (vai para o processo como o PDF da NF).
 */
export async function iniciarAgendamento(u: Usuario, nome: string, bytes: Uint8Array) {
  if (u.papel !== "empresa" || !u.empresa_cnpj) throw new Error("Só o fornecedor cria agendamentos (pelo login com o CNPJ da empresa).");
  const xml = ehXml(bytes) ? Buffer.from(bytes).toString("utf8").replace(/^\uFEFF/, "") : null;
  let previa;
  try {
    if (xml) conferirXmlAutorizado(xml);
    previa = await analisarDocumento(xml ? { tipo: "xml", conteudo: xml } : { tipo: "pdf", conteudo: Buffer.from(bytes).toString("base64") });
  } catch (e) {
    const m = (e instanceof Error ? e.message : "arquivo inválido").replace(/\.+$/, "");
    throw new Error(xml ? `XML da NF-e: ${m}.` : `Não foi possível ler a NF: ${m}. Se puder, envie o XML da NF-e (mais seguro); ou o PDF da DANFE gerado pelo sistema emissor (não digitalizado).`);
  }
  const { nf } = previa;
  let danfe: Uint8Array | null = null;
  if (xml) {
    try { danfe = await danfeDoXml(xml); } catch (e) { throw new Error(`Não foi possível montar a DANFE a partir do XML: ${e instanceof Error ? e.message : "erro"}`); }
  }
  if (soDigitos(nf.emit_cnpj) !== u.empresa_cnpj) throw new Error(`Esta NF foi emitida pelo CNPJ ${nf.emit_cnpj}, diferente do CNPJ da sua empresa.`);
  const [ja] = await sql`select numero, status from notas where chave = ${nf.chave} and status <> 'arquivada' limit 1`;
  if (ja) throw new Error(`A NF ${ja.numero} já está registrada no Depósito (já foi recebida).`);
  const [outro] = await sql`select codigo, status from agendamentos where chave = ${nf.chave} and status in ('rascunho', 'solicitado', 'ajustes', 'confirmado')`;
  if (outro) throw new Error(`Já existe um agendamento para esta NF (código ${outro.codigo}). Abra-o na lista de agendamentos.`);
  const [emp] = await sql`select nome from empresas where cnpj = ${u.empresa_cnpj}`;
  const [contato] = await sql`select email from usuarios where id = ${u.id}`;
  let id = 0;
  for (let t = 0; t < 5 && !id; t++) {
    try {
      const [a] = await sql`insert into agendamentos (codigo, empresa_cnpj, empresa_nome, criado_por, chave, numero_nf, serie, valor, data_emissao, oc, dados, itens,
                                                       contato_nome, contato_email)
        values (${novoCodigo()}, ${u.empresa_cnpj}, ${emp?.nome ?? nf.emit_nome}, ${u.id}, ${nf.chave}, ${nf.numero}, ${nf.serie || null}, ${nf.valor},
                ${nf.data_emissao}, ${nf.oc || null}, ${sql.json(nf.dados as never)}, ${sql.json(nf.itens as never)},
                ${u.nome}, ${contato?.email ?? null})
        returning id`;
      id = a.id;
    } catch (e) {
      if (!(e instanceof Error && /agendamentos_codigo/.test(e.message))) throw e;
    }
  }
  await sql`update agendamentos set origem = ${xml ? "xml" : "pdf"} where id = ${id}`;
  await evento(sql, id, u, `Rascunho criado a partir da NF ${nf.numero} (${xml ? "lida do XML autorizado da NF-e" : "lida do PDF da DANFE"})`);
  if (xml && danfe) {
    await guardarArquivo(u, id, "xml", nome, bytes);
    await guardarArquivo(u, id, "nf", `DANFE NF ${nf.numero} (gerada do XML).pdf`, danfe);
  } else await guardarArquivo(u, id, "nf", nome, bytes);
  return id;
}

export type DadosAgendamento = {
  oc?: string; processo?: string; primeira_entrega?: boolean; laudo_emissao?: string; volumes?: number | null; peso_kg?: number | null;
  veiculo?: string; contato_nome?: string; contato_email?: string; obs?: string; data?: string; janela_id?: number;
  termos?: string[]; // chaves das declarações marcadas
};

const texto = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max) || null;

// ------------------------------------------------------------------ verificador das etiquetas GS1

/** Confere o formato das leituras que vêm do navegador (não confia no tamanho nem no conteúdo). */
function leiturasValidas(v: unknown): Leitura[] {
  if (!Array.isArray(v) || v.length > 3000) throw new Error("Leitura das etiquetas inválida. Recarregue a página e tente de novo.");
  return v.map((x) => {
    const l = (x ?? {}) as Record<string, unknown>;
    const arquivo = Number(l.arquivo);
    return { formato: String(l.formato ?? "").slice(0, 40), simbologia: String(l.simbologia ?? "").slice(0, 6), texto: String(l.texto ?? "").slice(0, 600), pagina: Math.max(1, Math.min(9999, Number(l.pagina) || 1)),
      ...(arquivo >= 1 && arquivo <= 50 ? { arquivo: Math.floor(arquivo) } : {}) };
  });
}

/** Verifica as etiquetas lidas no PDF contra o manual e contra os dados do agendamento (OC, itens da NF, SSCC já usados). */
/** PI escrito no item da NF: "PI 190012345", ou o NSN completo ("8405-19-001-2345"), cujo NIIN é o PI. */
function pisDoItem(i: ItemNF) {
  const textos = [i.codigo, i.descricao, i.infAd];
  const pis = new Set(pisNoTexto(...textos).filter((p) => /^19\d{7}$/.test(p)));
  for (const t of textos) for (const m of (t ?? "").matchAll(/\b\d{4}[-. ]?(19)[-. ]?(\d{3})[-. ]?(\d{4})\b/g)) pis.add(`19${m[2]}${m[3]}`);
  return [...pis];
}

export async function verificarEtiquetasAgendamento(u: Usuario, id: number, leituras: unknown, nomes?: string[]): Promise<ResultadoEtiquetas> {
  const [a] = await sql<Agendamento[]>`select ${COLS} from agendamentos a where a.id = ${id}`;
  if (!a || (u.papel === "empresa" ? a.empresa_cnpj !== u.empresa_cnpj : !(await podeAnalisarAgendamento(u)))) throw new Error("Agendamento não encontrado.");
  const ls = leiturasValidas(leituras);
  const usados = await sql<{ sscc: string; codigo: string }[]>`
    select distinct e->>'sscc' as sscc, ag.codigo
    from agendamento_arquivos f join agendamentos ag on ag.id = f.agendamento_id
    cross join jsonb_array_elements(f.verificacao -> 'etiquetas') e
    where f.tipo = 'etiquetas' and f.substituido_em is null and f.agendamento_id <> ${id}
      and ag.status not in ('rascunho', 'cancelado', 'recusado') and e->>'sscc' is not null`;
  // PI provável de cada item pela correlação com o catálogo do estoque (a mesma usada na Contagem)
  const provaveis = new Map<number, Set<string>>();
  try {
    const { correlacionarNota } = await import("./estoque");
    const { linhas } = await correlacionarNota({ emit_cnpj: a.empresa_cnpj, itens: a.itens });
    for (const l of linhas) if (l.item && ["pi", "confirmada", "alta"].includes(l.confianca)) provaveis.set(l.n, (provaveis.get(l.n) ?? new Set()).add(l.item.pi));
  } catch (e) { console.error("Correlação para as etiquetas falhou:", e); }
  const r = verificarEtiquetas(ls, {
    oc: a.oc, hoje: await hojeSP(), ssccUsados: usados,
    itens: (a.itens ?? []).map((i) => ({
      n: i.n, descricao: i.descricao, gtins: [i.gtin, i.gtinTrib].filter((g): g is string => !!g), lotes: (i.lotes ?? []).map((l) => ({ lote: l.lote, fab: l.fab ?? null })),
      pis: pisDoItem(i), pisProvaveis: [...(provaveis.get(i.n) ?? [])],
    })),
  });
  return nomes && nomes.length > 1 ? { ...r, arquivos: nomes.map((n) => n.slice(0, 120)) } : r;
}

/** O Depósito verifica de novo as etiquetas já enviadas (lidas no navegador a partir do PDF guardado) e guarda o resultado. */
export async function reverificarEtiquetas(u: Usuario, id: number, leituras: unknown) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Seu perfil não confere agendamentos.");
  const nomes = (await sql`select nome from agendamento_arquivos where agendamento_id = ${id} and tipo = 'etiquetas' and substituido_em is null order by id`).map((f) => f.nome as string);
  const r = await verificarEtiquetasAgendamento(u, id, leituras, nomes);
  await sql`update agendamento_arquivos set verificacao = ${sql.json(r as never)} where agendamento_id = ${id} and tipo = 'etiquetas' and substituido_em is null`;
  return r;
}

/** O fornecedor envia (ou troca) o laudo ou as etiquetas. As etiquetas só entram se passarem na verificação automática. */
export async function enviarArquivoAgendamento(u: Usuario, id: number, tipo: TipoArquivo, arquivos: { nome: string; bytes: Uint8Array }[], leituras?: unknown) {
  const [a] = await sql`select status, empresa_cnpj from agendamentos where id = ${id}`;
  if (!a || (u.papel === "empresa" && a.empresa_cnpj !== u.empresa_cnpj)) throw new Error("Agendamento não encontrado.");
  if (!(await podeAnalisarAgendamento(u)) && u.papel !== "empresa") throw new Error("Seu perfil não envia arquivos de agendamento.");
  if (!["rascunho", "solicitado", "ajustes", "confirmado"].includes(a.status)) throw new Error("Este agendamento já foi encerrado.");
  if (tipo === "nf" || tipo === "xml") throw new Error("Para trocar a NF, cancele este agendamento e crie outro com o arquivo correto.");
  let verificacao: ResultadoEtiquetas | null = null;
  if (tipo === "etiquetas") {
    if (leituras === undefined) throw new Error("As etiquetas precisam passar pela verificação automática. Recarregue a página e envie de novo.");
    verificacao = await verificarEtiquetasAgendamento(u, id, leituras, arquivos.map((f) => f.nome));
    if (!verificacao.ok && u.papel === "empresa")
      throw new Error(`As etiquetas não estão de acordo com o Manual de Embalagem (MAR 71000/522N). Corrija e envie de novo: ${verificacao.erros.join(" ")}`);
  }
  if (arquivos.length > 1 && tipo !== "laudo" && tipo !== "etiquetas") throw new Error("Envie um arquivo só.");
  await guardarArquivos(u, id, tipo, arquivos, verificacao);
  // o fornecedor trocou um arquivo depois de confirmado: volta para conferência
  if (u.papel === "empresa" && (a.status === "confirmado" || a.status === "ajustes")) {
    await sql`update agendamentos set status = 'solicitado', atualizado_em = now() where id = ${id}`;
    await evento(sql, id, u, "Arquivo substituído pelo fornecedor: o agendamento volta para a conferência");
  }
}

/** Passo 2 (e correções): o fornecedor completa os dados, escolhe a janela e envia para a conferência. */
export async function enviarAgendamento(u: Usuario, id: number, d: DadosAgendamento) {
  const [a] = await sql<Agendamento[]>`select ${COLS} from agendamentos a where a.id = ${id}`;
  if (!a || u.papel !== "empresa" || a.empresa_cnpj !== u.empresa_cnpj) throw new Error("Agendamento não encontrado.");
  if (!["rascunho", "solicitado", "ajustes", "confirmado"].includes(a.status)) throw new Error("Este agendamento já foi encerrado.");
  const cfg = await configAgendamento();
  const arqs = await sql`select tipo from agendamento_arquivos where agendamento_id = ${id} and substituido_em is null`;
  const tem = (t: TipoArquivo) => arqs.some((x) => x.tipo === t);
  const faltam = ((a.sem_laudo ? ["etiquetas"] : ["laudo", "etiquetas"]) as TipoArquivo[]).filter((t) => !tem(t)).map((t) => NOME_ARQUIVO[t]);
  if (faltam.length) throw new Error(`Falta enviar: ${faltam.join(" e ")}.`);
  // etiquetas: só segue com a verificação automática aprovada (as enviadas antes do verificador precisam ser reenviadas)
  if (a.status === "rascunho" || a.status === "ajustes") {
    const [et] = await sql`select verificacao from agendamento_arquivos where agendamento_id = ${id} and tipo = 'etiquetas' and substituido_em is null`;
    if (!et?.verificacao?.ok) throw new Error("As etiquetas ainda não passaram na verificação automática. Envie de novo o PDF das etiquetas (passo 2).");
  }
  // OC: vem da própria NF; só é pedida quando a NF não traz
  const oc = texto(d.oc, 60) ?? a.oc;
  if (!oc) throw new Error("A NF não traz o número da Ordem de Compra (OC). Informe a OC.");
  const hoje = await hojeSP();
  if (!a.sem_laudo) {
    if (!d.laudo_emissao || !/^\d{4}-\d{2}-\d{2}$/.test(d.laudo_emissao)) throw new Error("Informe a data de emissão do laudo laboratorial.");
    if (d.laudo_emissao > hoje) throw new Error("A data de emissão do laudo não pode ser no futuro.");
    const limite = new Date(`${hoje}T12:00:00Z`); limite.setUTCMonth(limite.getUTCMonth() - cfg.laudoMeses);
    if (d.laudo_emissao < limite.toISOString().slice(0, 10))
      throw new Error(`O laudo laboratorial foi emitido há mais de ${cfg.laudoMeses} meses. Materiais com laudo fora do prazo são recusados: providencie um laudo novo.`);
  }
  // declarações (termos de consentimento): todas obrigatórias
  const exigidos = termosExigidos(a.sem_laudo);
  if (exigidos.some((k) => !d.termos?.includes(k))) throw new Error("Marque todas as declarações para enviar o agendamento.");
  const termos = { chaves: exigidos, textos: exigidos.map((k) => TERMOS[k]), em: new Date().toISOString() };
  const termosNovos = !a.termos || exigidos.join() !== a.termos.chaves.join();
  // remarcação de um confirmado na mesma janela não muda nada; mudar a janela volta para a conferência
  const mesmaJanela = a.status === "confirmado" && a.data === d.data && a.janela_id === Number(d.janela_id);
  const j = await conferirVaga(String(d.data), Number(d.janela_id), id, false, a.empresa_cnpj);
  const novoStatus = mesmaJanela ? "confirmado" : "solicitado";
  await sql.begin(async (tx) => {
    await tx`update agendamentos set oc = ${oc}, laudo_emissao = ${a.sem_laudo ? null : d.laudo_emissao!}, termos = ${tx.json(termos as never)}, volumes = ${d.volumes && d.volumes > 0 ? Math.round(d.volumes) : null},
               data = ${d.data!}::date, janela_id = ${j.id}, inicio = ${j.inicio}::time, fim = ${j.fim}::time, status = ${novoStatus}, atualizado_em = now() where id = ${id}`;
    const quando = `${d.data!.split("-").reverse().join("/")}, ${j.inicio}–${j.fim}`;
    if (termosNovos) await evento(tx as never, id, u, `Declarações do fornecedor: ${termos.textos.map((t, i) => `(${i + 1}) ${t}`).join(" ")}`);
    await evento(tx as never, id, u, a.status === "rascunho" ? `Agendamento enviado ao Depósito: entrega pedida para ${quando}` : novoStatus === "confirmado" ? "Dados da entrega atualizados" : `Agendamento reenviado para conferência: ${quando}`);
  });
  await garantirNotaAguardando(u, id);
}

/**
 * A NF do agendamento aparece no sistema como "Aguardando entrega", com a previsão (a data do agendamento),
 * desde que o fornecedor envia o agendamento. Mudou a data: a previsão acompanha.
 */
async function garantirNotaAguardando(u: Usuario, id: number) {
  const [a] = await sql<Agendamento[]>`select ${COLS} from agendamentos a where a.id = ${id}`;
  if (!a?.data) return;
  if (a.nota_id) {
    await sql`update notas set previsao_entrega = ${a.data}::date, oc = coalesce(oc, ${a.oc}) where id = ${a.nota_id} and status = 'aguardando_entrega'`;
    return;
  }
  const arqs = await sql<{ id: number; tipo: TipoArquivo }[]>`select id, tipo from agendamento_arquivos where agendamento_id = ${id} and substituido_em is null and tipo in ('xml', 'nf')`;
  const xmlArq = arqs.find((f) => f.tipo === "xml"), nfArq = arqs.find((f) => f.tipo === "nf");
  const arq = xmlArq ?? nfArq;
  if (!arq) return;
  const bytes = (await arquivoDoAgendamento(u, arq.id))?.bytes;
  if (!bytes) return;
  const doc = xmlArq ? { tipo: "xml" as const, conteudo: Buffer.from(bytes).toString("utf8").replace(/^\uFEFF/, "") } : { tipo: "pdf" as const, conteudo: Buffer.from(bytes).toString("base64") };
  const r = await cadastrarPorDocumento(u, doc, { oc: a.oc ?? undefined, autorizado: true, aguardandoEntrega: a.data,
    obs: `NF registrada pelo agendamento de entrega (código ${a.codigo}), com entrega prevista para ${dataBR(a.data)}.` });
  await sql`update agendamentos set nota_id = ${r.id} where id = ${id}`;
}

/** Agendamento encerrado sem entrega (cancelado, recusado, não compareceu): a NF que aguardava a entrega sai do sistema. */
async function removerNotaAguardando(id: number) {
  const [a] = await sql`select nota_id from agendamentos where id = ${id}`;
  if (!a?.nota_id) return;
  const [n] = await sql`delete from notas where id = ${a.nota_id} and status = 'aguardando_entrega' returning id`;
  if (n) await sql`update agendamentos set nota_id = null where id = ${id}`;
}

export async function enviarMensagem(u: Usuario, id: number, mensagem: string) {
  const t = mensagem.trim().slice(0, 4000);
  if (!t) throw new Error("Escreva a mensagem.");
  const [a] = await sql`select empresa_cnpj, status from agendamentos where id = ${id}`;
  if (!a || (u.papel === "empresa" && a.empresa_cnpj !== u.empresa_cnpj)) throw new Error("Agendamento não encontrado.");
  if (u.papel !== "empresa" && !(await podeAnalisarAgendamento(u))) throw new Error("Só quem atende os fornecedores responde as conversas (marca “Atende fornecedores” no cadastro de usuário).");
  await sql`insert into agendamento_eventos (agendamento_id, usuario_nome, fornecedor, texto, mensagem)
            values (${id}, ${u.papel === "empresa" ? u.nome : `${u.nome} (Depósito)`}, ${u.papel === "empresa"}, ${t}, true)`;
  await sql`update agendamentos set atualizado_em = now() where id = ${id}`;
  // o fornecedor que ainda está montando o agendamento (rascunho) também precisa saber que o Depósito respondeu
  if (u.papel !== "empresa") avisarFornecedor(id, "mensagem");
}

export async function cancelarAgendamento(u: Usuario, id: number, motivo: string) {
  const [a] = await sql`select status, empresa_cnpj from agendamentos where id = ${id}`;
  if (!a) throw new Error("Agendamento não encontrado.");
  const interno = await podeAnalisarAgendamento(u);
  if (!interno && (u.papel !== "empresa" || a.empresa_cnpj !== u.empresa_cnpj)) throw new Error("Agendamento não encontrado.");
  if (!["rascunho", "solicitado", "ajustes", "confirmado"].includes(a.status)) throw new Error("Este agendamento já foi encerrado.");
  await sql`update agendamentos set status = 'cancelado', motivo = ${texto(motivo, 500)}, atualizado_em = now() where id = ${id}`;
  await evento(sql, id, u, `Agendamento cancelado${motivo.trim() ? `: ${motivo.trim()}` : ""}`);
  await removerNotaAguardando(id);
  if (u.papel !== "empresa" && a.status !== "rascunho") avisarFornecedor(id, "cancelado", texto(motivo, 500));
}

/** Conferência prévia do Depósito: confirma a data (pode trocar a janela), pede ajustes ou recusa. */
export async function analisarAgendamento(u: Usuario, id: number, d: {
  decisao: "confirmar" | "ajustes" | "recusar"; nf_ok: boolean; laudo_ok: boolean; etiquetas_ok: boolean; motivo?: string; data?: string; janela_id?: number;
}) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Seu perfil não confere agendamentos.");
  const [a] = await sql<Agendamento[]>`select ${COLS} from agendamentos a where a.id = ${id}`;
  if (!a) throw new Error("Agendamento não encontrado.");
  if (!["solicitado", "ajustes", "confirmado"].includes(a.status)) throw new Error("Este agendamento não está aguardando conferência.");
  const motivo = texto(d.motivo, 1000);
  const marcas = sql`nf_ok = ${d.nf_ok}, laudo_ok = ${d.laudo_ok}, etiquetas_ok = ${d.etiquetas_ok}, analisado_em = now(), analisado_por = ${u.nome}, atualizado_em = now()`;
  if (d.decisao === "confirmar") {
    if (!d.nf_ok || !d.laudo_ok || !d.etiquetas_ok) throw new Error("Para confirmar, marque a NF, o laudo e as etiquetas como conferidos. Se algo estiver errado, peça ajustes.");
    const data = d.data || a.data || "";
    const j = await conferirVaga(data, Number(d.janela_id || a.janela_id), id, true, a.empresa_cnpj);
    await sql`update agendamentos set status = 'confirmado', data = ${data}::date, janela_id = ${j.id}, inicio = ${j.inicio}::time, fim = ${j.fim}::time, motivo = ${motivo}, ${marcas} where id = ${id}`;
    await evento(sql, id, u, `Agendamento confirmado para ${data.split("-").reverse().join("/")}, ${j.inicio}–${j.fim}${motivo ? `. ${motivo}` : ""}`);
    await garantirNotaAguardando(u, id);
    // etiquetas conferidas: o PDF não é mais necessário (fica o resultado da verificação)
    { const { apagarArquivosAgendamento } = await import("./limpeza"); await apagarArquivosAgendamento(id, "etiquetas"); }
    const mudou = a.data !== data || a.janela_id !== j.id;
    if (a.status !== "confirmado") avisarFornecedor(id, "confirmado", motivo);
    else if (mudou) avisarFornecedor(id, "data_alterada", motivo);
  } else {
    if (!motivo) throw new Error(d.decisao === "ajustes" ? "Descreva o que o fornecedor precisa corrigir." : "Informe o motivo da recusa.");
    const status = d.decisao === "ajustes" ? "ajustes" : "recusado";
    await sql`update agendamentos set status = ${status}, motivo = ${motivo}, ${marcas} where id = ${id}`;
    await evento(sql, id, u, `${d.decisao === "ajustes" ? "Ajustes pedidos" : "Agendamento recusado"}: ${motivo}`);
    if (status === "recusado") await removerNotaAguardando(id);
    avisarFornecedor(id, status, motivo);
  }
}

/** No dia: o Pré-Recebimento confirma a chegada. A NF é cadastrada (Pré Recebimento) e recebe a NF, o laudo e as etiquetas. */
export async function registrarChegada(u: Usuario, id: number) {
  if (!(await podeReceberAgendamento(u))) throw new Error("Seu perfil não confirma a chegada de entregas.");
  const [a] = await sql<Agendamento[]>`select ${COLS} from agendamentos a where a.id = ${id}`;
  if (!a) throw new Error("Agendamento não encontrado.");
  if (a.status !== "confirmado") throw new Error(`Entrega ${a.codigo}: só entregas confirmadas podem ser recebidas (situação: ${NOME_STATUS_AG[a.status]}).`);
  const arqs = await sql<{ id: number; tipo: TipoArquivo; nome: string; verificacao: ResultadoEtiquetas | null }[]>`select id, tipo, nome, verificacao from agendamento_arquivos where agendamento_id = ${id} and substituido_em is null order by id`;
  const bytesDe = async (t: TipoArquivo) => { const f = arqs.find((x) => x.tipo === t); const r = f ? await arquivoDoAgendamento(u, f.id) : null; return f && r ? { nome: f.nome, bytes: r.bytes } : null; };
  const nfArq = await bytesDe("nf");
  const [docsNaNota] = a.nota_id ? await sql`select count(*)::int as n from documentos where nota_id = ${a.nota_id}` : [];
  if (!nfArq && !docsNaNota?.n) throw new Error(`Entrega ${a.codigo}: o PDF da NF não está no agendamento.`);
  // com o XML autorizado, a NF é cadastrada pelo XML (dados completos e o XML guardado na NF)
  const xmlArq = await bytesDe("xml");
  const doc = xmlArq ? { tipo: "xml" as const, conteudo: Buffer.from(xmlArq.bytes).toString("utf8").replace(/^\uFEFF/, "") } : nfArq ? { tipo: "pdf" as const, conteudo: Buffer.from(nfArq.bytes).toString("base64") } : null;
  const verifEtiq = arqs.find((f) => f.tipo === "etiquetas" && f.verificacao)?.verificacao;
  const obsChegada = `Entrega agendada (código ${a.codigo}) recebida no Pré-Recebimento${a.volumes ? ` · ${a.volumes} volume(s)` : ""}.`
    + (verifEtiq ? ` Etiquetas conferidas no agendamento: ${verifEtiq.resumo}.` : "");
  let r: { id: number; anexado: boolean };
  const [aguardando] = a.nota_id ? await sql`select id from notas where id = ${a.nota_id} and status = 'aguardando_entrega'` : [];
  if (aguardando) {
    // a NF já estava no sistema "Aguardando entrega": vai para a primeira etapa (Pré Recebimento), com a chegada de agora
    const etapa = (await etapasAtivas())[0];
    if (!etapa) throw new Error("Nenhuma etapa configurada no caminho da NF.");
    await sql.begin(async (tx) => {
      await tx`update notas set status = 'em_tramite', etapa_id = ${etapa.id}, etapa_desde = now(), recebida_em = now() where id = ${a.nota_id}`;
      await registrarEvento(tx, { nota_id: a.nota_id!, tipo: "avanco", movimento: true, de_nome: "Aguardando entrega", para_etapa_id: etapa.id, para_status: "em_tramite", para_nome: etapa.nome, usuario: u, texto: obsChegada });
    });
    r = { id: a.nota_id!, anexado: false };
  } else {
    if (!doc) throw new Error(`Entrega ${a.codigo}: o PDF da NF não está no agendamento.`);
    r = await cadastrarPorDocumento(u, doc, { oc: a.oc ?? undefined, autorizado: true, obs: obsChegada });
  }
  const tipos = await sql<{ id: number; nome: string }[]>`select id, nome from tipos_documento where ativo`;
  const tipoId = (re: RegExp) => tipos.find((t) => re.test(t.nome))?.id ?? 0;
  // vão para os documentos da NF: a NF e todos os laudos (as etiquetas já foram conferidas no agendamento e não ficam guardadas)
  const anexos: { f: (typeof arqs)[number]; tipo: number }[] = [
    ...arqs.filter((f) => f.tipo === "nf").slice(0, 1).map((f) => ({ f, tipo: tipoId(new RegExp(`^${TIPO_NF.replace(/[()]/g, "\\$&")}$`)) })),
    ...arqs.filter((f) => f.tipo === "laudo").map((f) => ({ f, tipo: tipoId(/laudos? do fornecedor/i) })),
  ];
  const avisos: string[] = [];
  for (const { f, tipo: tid } of anexos) {
    if (!tid) continue;
    const lido = await arquivoDoAgendamento(u, f.id);
    if (!lido) continue;
    try {
      await enviarDocumento(u, r.id, tid, new File([Buffer.from(lido.bytes)], f.nome, { type: "application/pdf" }), { semAssinatura: true });
    } catch (e) {
      avisos.push(`${NOME_ARQUIVO[f.tipo]} (${f.nome}): ${e instanceof Error ? e.message : "não anexado"}`);
    }
  }
  await sql`update agendamentos set status = 'recebido', nota_id = ${r.id}, recebido_em = now(), recebido_por = ${u.nome}, atualizado_em = now() where id = ${id}`;
  await evento(sql, id, u, `Chegada confirmada: NF ${a.numero_nf} cadastrada no Pré-Recebimento${r.anexado ? " (a NF já estava cadastrada: os dados foram anexados)" : ""}`);
  // os PDFs já estão nos documentos da NF: as cópias do agendamento saem do armazenamento
  if (!avisos.length) { const { apagarArquivosAgendamento } = await import("./limpeza"); await apagarArquivosAgendamento(id); }
  avisarFornecedor(id, "recebido");
  return { notaId: r.id, numero: a.numero_nf, avisos };
}

export async function marcarNaoCompareceu(u: Usuario, id: number) {
  if (!(await podeReceberAgendamento(u))) throw new Error("Seu perfil não registra a chegada de entregas.");
  const [a] = await sql`update agendamentos set status = 'nao_compareceu', atualizado_em = now() where id = ${id} and status = 'confirmado' returning codigo`;
  if (!a) throw new Error("Só entregas confirmadas podem ser marcadas como não comparecidas.");
  await evento(sql, id, u, "Fornecedor não compareceu na data agendada");
  await removerNotaAguardando(id);
  avisarFornecedor(id, "nao_compareceu");
}

// ------------------------------------------------------------------ configuração (administrador)

export async function salvarJanelas(u: Usuario, linhas: { id?: number; dia_semana: number; inicio: string; fim: string; capacidade: number; ativo: boolean }[]) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral configura o calendário.");
  for (const l of linhas) {
    if (!(l.dia_semana >= 0 && l.dia_semana <= 6) || !/^\d{2}:\d{2}$/.test(l.inicio) || !/^\d{2}:\d{2}$/.test(l.fim) || l.fim <= l.inicio) throw new Error("Confira os horários: o fim precisa ser depois do início.");
    if (!(l.capacidade >= 0 && l.capacidade <= 50)) throw new Error("Capacidade inválida (0 a 50 fornecedores por janela).");
  }
  await sql.begin(async (tx) => {
    for (const l of linhas) {
      if (l.id) await tx`update agendamento_janelas set dia_semana = ${l.dia_semana}, inicio = ${l.inicio}::time, fim = ${l.fim}::time, capacidade = ${l.capacidade}, ativo = ${l.ativo} where id = ${l.id}`;
      else await tx`insert into agendamento_janelas (dia_semana, inicio, fim, capacidade, ativo) values (${l.dia_semana}, ${l.inicio}::time, ${l.fim}::time, ${l.capacidade}, ${l.ativo})`;
    }
  });
}

export async function salvarConfigAgendamento(u: Usuario, c: ConfigAgendamento) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral configura o agendamento.");
  const pares: [string, number][] = [["agendamento_antecedencia_dias", c.antecedencia], ["agendamento_horizonte_dias", c.horizonte], ["agendamento_laudo_meses", c.laudoMeses]];
  for (const [k, v] of pares) {
    if (!(Number.isInteger(v) && v >= 0 && v <= 365)) throw new Error("Valores inválidos.");
    await sql`insert into config (chave, valor) values (${k}, ${String(v)}) on conflict (chave) do update set valor = excluded.valor`;
  }
}

export async function bloquearDia(u: Usuario, data: string, motivo: string) {
  if (u.papel !== "admin" && !(await podeAnalisarAgendamento(u))) throw new Error("Seu perfil não bloqueia dias.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !motivo.trim()) throw new Error("Informe a data e o motivo (ex.: feriado, inventário).");
  await sql`insert into agendamento_bloqueios (data, motivo) values (${data}::date, ${motivo.trim().slice(0, 200)}) on conflict (data) do update set motivo = excluded.motivo`;
}
export async function desbloquearDia(u: Usuario, data: string) {
  if (u.papel !== "admin" && !(await podeAnalisarAgendamento(u))) throw new Error("Seu perfil não altera bloqueios.");
  await sql`delete from agendamento_bloqueios where data = ${data}::date`;
}

/** Bloqueia um horário (janela) só numa data, sem bloquear o dia todo. */
export async function bloquearHorario(u: Usuario, data: string, janelaId: number, motivo: string) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Seu perfil não bloqueia horários.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !motivo.trim()) throw new Error("Informe o motivo do bloqueio do horário.");
  const [dia] = await agenda(data, data);
  const j = dia?.janelas.find((x) => x.id === Number(janelaId));
  if (!j) throw new Error("Horário inválido para este dia.");
  await sql`insert into agendamento_bloqueios_janela (data, janela_id, motivo, criado_por) values (${data}::date, ${j.id}, ${motivo.trim().slice(0, 200)}, ${u.nome})
            on conflict (data, janela_id) do update set motivo = excluded.motivo, criado_por = excluded.criado_por, criado_em = now()`;
  return `${data.split("-").reverse().join("/")}, ${j.inicio}–${j.fim}`;
}
export async function desbloquearHorario(u: Usuario, data: string, janelaId: number) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Seu perfil não altera bloqueios.");
  await sql`delete from agendamento_bloqueios_janela where data = ${data}::date and janela_id = ${janelaId}`;
}

/** Fornecedores para a reserva de vaga: os cadastrados (com e sem login), do mais usado ao menos usado. */
export async function fornecedoresParaReserva() {
  return sql<{ cnpj: string; nome: string; login: boolean }[]>`
    select e.cnpj, e.nome, exists (select 1 from usuarios u where u.empresa_cnpj = e.cnpj and u.papel = 'empresa' and u.ativo) as login
    from empresas e order by (select count(*) from agendamentos a where a.empresa_cnpj = e.cnpj) desc, e.nome limit 2000`;
}

/**
 * O Depósito reserva uma vaga (dia e janela) para um fornecedor: a entrega foi combinada fora do sistema e a vaga fica
 * marcada, aguardando o fornecedor enviar a NF. "exclusivo": o dia fica só para este fornecedor.
 */
export async function reservarVaga(u: Usuario, d: { data: string; janelaId: number; fornecedor: string; nome?: string; exclusivo: boolean; obs?: string }) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Só quem atende os fornecedores reserva vagas.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.data)) throw new Error("Escolha o dia.");
  if (d.data < (await hojeSP())) throw new Error("O dia não pode ser no passado.");
  const cnpjF = soDigitos(d.fornecedor).slice(-14);
  if (cnpjF.length !== 14) throw new Error("Escolha o fornecedor na lista (ou digite o CNPJ com 14 dígitos).");
  const [emp] = await sql`select nome from empresas where cnpj = ${cnpjF}`;
  const nome = (emp?.nome as string | undefined) ?? texto(d.nome, 200);
  if (!nome) throw new Error("Este CNPJ ainda não está cadastrado: informe também o nome do fornecedor.");
  const [dia] = await agenda(d.data, d.data, undefined, cnpjF);
  if (dia.bloqueio) throw new Error(`O dia está bloqueado (${dia.bloqueio}). Desbloqueie antes de reservar.`);
  const j = dia.janelas.find((x) => x.id === Number(d.janelaId));
  if (!j) throw new Error("Escolha um horário de recebimento válido para o dia.");
  if (j.bloqueio) throw new Error(`Este horário está bloqueado neste dia (${j.bloqueio}). Desbloqueie antes de reservar.`);
  if (dia.exclusivoDe) throw new Error(`O dia já é exclusivo de ${dia.exclusivoDe}.`);
  if (dia.reservas.some((r) => !r.usada && r.empresa_cnpj === cnpjF)) throw new Error(`${nome} já tem vaga reservada neste dia.`);
  if (d.exclusivo) {
    const outros = await sql`select distinct empresa_nome from agendamentos where data = ${d.data}::date and status in ('solicitado', 'ajustes', 'confirmado') and empresa_cnpj <> ${cnpjF}`;
    const nomes = [...outros.map((o) => o.empresa_nome as string), ...dia.reservas.filter((r) => !r.usada && r.empresa_cnpj !== cnpjF).map((r) => r.empresa_nome)];
    if (nomes.length) throw new Error(`Para deixar o dia exclusivo, o dia não pode ter entregas de outros fornecedores (${[...new Set(nomes)].join(", ")}).`);
  }
  await sql`insert into agendamento_reservas (data, janela_id, empresa_cnpj, empresa_nome, exclusivo, obs, criado_por)
            values (${d.data}::date, ${j.id}, ${cnpjF}, ${nome}, ${d.exclusivo}, ${texto(d.obs, 300)}, ${u.nome})`;
  avisarReserva(cnpjF, nome, d.data, j.inicio, j.fim);
  return { nome, quando: `${d.data.split("-").reverse().join("/")}, ${j.inicio}–${j.fim}` };
}

export async function cancelarReserva(u: Usuario, id: number) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Só quem atende os fornecedores cancela reservas.");
  const [r] = await sql`update agendamento_reservas set cancelado_em = now(), cancelado_por = ${u.nome} where id = ${id} and cancelado_em is null returning empresa_nome`;
  if (!r) throw new Error("Reserva não encontrada (talvez já cancelada).");
  return r.empresa_nome as string;
}

/** Rascunhos abandonados (mais de 15 dias) são descartados. */
export async function limparRascunhos() {
  await sql`update agendamentos set status = 'cancelado', motivo = 'Rascunho não enviado em 15 dias', atualizado_em = now()
            where status = 'rascunho' and atualizado_em < now() - interval '15 days'`;
}

export type MensagemChat = { id: number; texto: string; autor: string; fornecedor: boolean; em: string };

/** Mensagens da conversa do agendamento (da mais antiga para a mais nova); marca como lidas para quem abriu. */
export async function mensagensDoAgendamento(u: Usuario, id: number): Promise<MensagemChat[] | null> {
  const [a] = await sql`select empresa_cnpj from agendamentos where id = ${id}`;
  if (!a || (u.papel === "empresa" && a.empresa_cnpj !== u.empresa_cnpj)) return null;
  const ms = await sql<{ id: number; texto: string; usuario_nome: string | null; fornecedor: boolean; criado_em: Date }[]>`
    select id, texto, usuario_nome, fornecedor, criado_em from agendamento_eventos where agendamento_id = ${id} and mensagem order by criado_em, id`;
  const { marcarAgendamentoLido } = await import("./notificacoes");
  await marcarAgendamentoLido(u, id);
  // o fornecedor não sabe quem do Depósito respondeu (o nome fica só para o Depósito e no histórico da NF)
  const anonimo = u.papel === "empresa";
  return ms.map((m) => ({ id: m.id, texto: m.texto, autor: anonimo && !m.fornecedor ? "Depósito" : m.usuario_nome ?? "—", fornecedor: m.fornecedor, em: m.criado_em.toISOString() }));
}

export type Conversa = { id: number; codigo: string; empresa: string; numero_nf: string; status: StatusAgendamento; ultima: string; ultimaDoFornecedor: boolean; aguardando: boolean; em: Date; mensagens: number; naoLidas: number };

/** Caixa de entrada do atendimento: os agendamentos com conversa, da mais recente para a mais antiga. */
export async function conversas(u: Usuario): Promise<Conversa[]> {
  return sql<Conversa[]>`
    select a.id, a.codigo, a.empresa_nome as empresa, a.numero_nf, a.status, m.texto as ultima, m.fornecedor as "ultimaDoFornecedor", m.criado_em as em,
           (m.fornecedor and m.criado_em > coalesce(a.ciente_em, '-infinity')) as aguardando,
           (select count(*)::int from agendamento_eventos x where x.agendamento_id = a.id and x.mensagem) as mensagens,
           (select count(*)::int from agendamento_eventos x left join agendamento_leituras l on l.agendamento_id = a.id and l.usuario_id = ${u.id}
             where x.agendamento_id = a.id and x.mensagem and x.fornecedor = ${u.papel !== "empresa"} and x.criado_em > coalesce(l.lido_em, '-infinity')) as "naoLidas"
    from agendamentos a
    join lateral (select texto, fornecedor, criado_em from agendamento_eventos e where e.agendamento_id = a.id and e.mensagem order by criado_em desc, id desc limit 1) m on true
    where ${visivel(u)}
    order by m.criado_em desc limit 200`;
}

/** Quantas conversas esperam resposta deste lado (a última mensagem é do outro lado). */
export async function conversasAguardando(u: Usuario) {
  // fornecedor: conversas com mensagem do Depósito que ele ainda não viu (some ao abrir a conversa)
  if (u.papel === "empresa") {
    const [f] = await sql`
      select count(distinct a.id)::int as n from agendamentos a
      join agendamento_eventos e on e.agendamento_id = a.id and e.mensagem and not e.fornecedor
      left join agendamento_leituras l on l.agendamento_id = a.id and l.usuario_id = ${u.id}
      where a.empresa_cnpj = ${u.empresa_cnpj ?? "-"} and e.criado_em > coalesce(l.lido_em, '-infinity')`;
    return (f?.n as number) ?? 0;
  }
  // Depósito: conversas em que a última mensagem é do fornecedor (esperando resposta), sem ciência dada depois dela
  const [r] = await sql`select count(*)::int as n from agendamentos a where ${visivel(u)} and ${aguardaResposta()}`;
  return (r?.n as number) ?? 0;
}

/** Depósito: ciência da mensagem do fornecedor que não precisa de resposta (a conversa sai de "aguardando resposta"). */
export async function darCiencia(u: Usuario, id: number) {
  if (!(await podeAnalisarAgendamento(u))) throw new Error("Só quem atende os fornecedores dá ciência nas conversas.");
  const [a] = await sql`update agendamentos set ciente_em = now(), ciente_por = ${u.nome} where id = ${id} returning id`;
  if (!a) throw new Error("Agendamento não encontrado.");
  const { marcarAgendamentoLido } = await import("./notificacoes");
  await marcarAgendamentoLido(u, id);
}

/**
 * Administrador geral: exclui o agendamento com todo o histórico (eventos, conversa e arquivos).
 * A NF que só aguardava esta entrega sai junto; a NF já recebida continua no trâmite, sem o histórico do agendamento.
 */
export async function excluirAgendamento(u: Usuario, id: number) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral exclui o histórico de um agendamento.");
  const [a] = await sql`select codigo, numero_nf, nota_id from agendamentos where id = ${id}`;
  if (!a) throw new Error("Agendamento não encontrado.");
  const { apagarArquivosAgendamento } = await import("./limpeza");
  await apagarArquivosAgendamento(id);
  await removerNotaAguardando(id);
  const [n] = await sql`select nota_id from agendamentos where id = ${id}`;
  await sql.begin(async (tx) => {
    await tx`delete from agendamentos where id = ${id}`;
    if (n?.nota_id) await registrarEvento(tx, { nota_id: n.nota_id as number, tipo: "ajuste", usuario: u, texto: `Histórico do agendamento ${a.codigo} (eventos e conversa com o fornecedor) excluído pelo administrador geral.` });
  });
  return { codigo: a.codigo as string, notaId: (n?.nota_id as number | null) ?? null };
}

/** Fornecedor: marca (ou desmarca) que a entrega não exige laudo laboratorial. Depois de enviado, volta para a conferência. */
export async function definirSemLaudo(u: Usuario, id: number, semLaudo: boolean) {
  const [a] = await sql`select status, empresa_cnpj, sem_laudo from agendamentos where id = ${id}`;
  if (!a || u.papel !== "empresa" || a.empresa_cnpj !== u.empresa_cnpj) throw new Error("Agendamento não encontrado.");
  if (!["rascunho", "solicitado", "ajustes", "confirmado"].includes(a.status)) throw new Error("Este agendamento já foi encerrado.");
  if (a.sem_laudo === semLaudo) return;
  const volta = a.status === "confirmado" || a.status === "ajustes";
  await sql`update agendamentos set sem_laudo = ${semLaudo}, laudo_ok = null, ${semLaudo ? sql`laudo_emissao = null,` : sql``}
              status = ${volta ? "solicitado" : a.status}, atualizado_em = now() where id = ${id}`;
  if (a.status !== "rascunho")
    await evento(sql, id, u, `${semLaudo ? "Fornecedor informou que a entrega não exige laudo laboratorial" : "Fornecedor informou que a entrega tem laudo laboratorial"}${volta ? ": o agendamento volta para a conferência" : ""}`);
}
