import "server-only";
import { sql } from "./db";
import { apagar } from "./arquivos";
import { registrarEvento } from "./fluxo";

/**
 * Limpeza do armazenamento (Cloudflare R2 / banco). Nenhum documento precisa ficar guardado depois da finalização da NF:
 * - versões substituídas e documentos removidos: o arquivo é apagado na hora (ninguém mais consegue abri-los);
 * - NF concluída (finalizada, retirada ou arquivada): com o pacote final conferido, os arquivos já saem na finalização;
 *   sem o pacote (trâmite antigo, ajuste do administrador), saem DIAS_CONCLUIDA dias depois da conclusão;
 * - agendamento: os PDFs saem quando a NF chega (já foram copiados para os documentos da NF) ou
 *   DIAS_AGENDAMENTO dias depois de recusado, cancelado ou não comparecido;
 * - partes de envios interrompidos e PDFs de assinaturas abandonadas, depois de 1 dia.
 * Os dados, o histórico e o registro das assinaturas (SHA-256, quem assinou) continuam no sistema.
 */
export const DIAS_CONCLUIDA = 30;
export const DIAS_AGENDAMENTO = 30;

async function apagarDocumentos(ids: number[]) {
  let ok = 0;
  for (const id of ids) {
    const [d] = await sql`select armazenamento, chave from documentos where id = ${id} and arquivo_excluido_em is null`;
    if (!d) continue;
    try {
      if (d.armazenamento === "r2" && d.chave) {
        // a mesma chave pode servir a outro documento ainda guardado (mesmo arquivo): só apaga se ninguém mais usa
        const [outro] = await sql`select 1 from documentos where chave = ${d.chave} and id <> ${id} and arquivo_excluido_em is null limit 1`;
        if (!outro) await apagar(d.chave as string);
      }
      await sql`update documentos set conteudo = null, arquivo_excluido_em = now() where id = ${id}`;
      ok++;
    } catch { /* tenta de novo na próxima limpeza */ }
  }
  return ok;
}

/** Documentos removidos ou substituídos por uma versão com mais assinaturas: apaga o arquivo (ninguém mais consegue abri-lo). */
export async function apagarRemovidos(notaId?: number) {
  const ids = (await sql`select id from documentos where removido_em is not null and arquivo_excluido_em is null
                         ${notaId ? sql`and nota_id = ${notaId}` : sql``} limit 500`).map((r) => r.id as number);
  return apagarDocumentos(ids);
}

/** PDFs de um agendamento (NF, laudo, etiquetas). */
export async function apagarArquivosAgendamento(agendamentoId: number, tipo?: string) {
  const arqs = await sql`select id, armazenamento, chave from agendamento_arquivos where agendamento_id = ${agendamentoId} and excluido_em is null ${tipo ? sql`and tipo = ${tipo}` : sql``}`;
  let ok = 0;
  for (const a of arqs) {
    try {
      if (a.armazenamento === "r2" && a.chave) await apagar(a.chave as string);
      await sql`update agendamento_arquivos set conteudo = null, excluido_em = now() where id = ${a.id}`;
      ok++;
    } catch { /* próxima limpeza */ }
  }
  return ok;
}

export async function limparArmazenamento() {
  const r = { removidos: 0, concluidas: 0, agendamentos: 0 };
  r.removidos = await apagarRemovidos();
  // NF concluídas há mais de DIAS_CONCLUIDA dias que ainda têm arquivos (finalizadas sem o pacote final, retiradas, arquivadas)
  const notas = await sql<{ id: number; ids: number[] }[]>`
    select n.id, array_agg(d.id) as ids from notas n join documentos d on d.nota_id = n.id and d.arquivo_excluido_em is null
    where n.status in ('finalizada', 'retirada', 'arquivada') and coalesce(n.concluida_em, n.etapa_desde) < now() - make_interval(days => ${DIAS_CONCLUIDA})
    group by n.id limit 200`;
  for (const n of notas) {
    const ok = await apagarDocumentos(n.ids);
    r.concluidas += ok;
    if (ok) await registrarEvento(sql, { nota_id: n.id, tipo: "pacote", usuario_nome: "Sistema",
      texto: `Arquivos dos documentos excluídos do sistema ${DIAS_CONCLUIDA} dias após a conclusão da NF (${ok} arquivo(s)). O histórico, os dados e o registro das assinaturas continuam na NF.` });
  }
  // agendamentos: recebidos (os arquivos já estão na NF) e encerrados sem entrega há mais de DIAS_AGENDAMENTO dias
  const ags = await sql`select distinct a.id from agendamentos a join agendamento_arquivos f on f.agendamento_id = a.id and f.excluido_em is null
    where a.status = 'recebido' or (a.status in ('recusado', 'cancelado', 'nao_compareceu') and a.atualizado_em < now() - make_interval(days => ${DIAS_AGENDAMENTO}))
    limit 300`;
  for (const a of ags) r.agendamentos += await apagarArquivosAgendamento(a.id as number);
  await sql`delete from envios_partes where criado_em < now() - interval '1 day'`;
  await sql`update assinaturas_token set pdf = null where pdf is not null and concluido_em is null and criado_em < now() - interval '1 day'`;
  return r;
}

/** Quanto está ocupado: arquivos no R2 e o tamanho do banco de dados (limites do plano gratuito: R2 10 GB, Neon 1 GB). */
export async function ocupacao() {
  const [[d], [a], [b], [n]] = await Promise.all([
    sql`select count(*)::int as arquivos, coalesce(sum(tamanho), 0)::bigint as bytes,
               coalesce(sum(tamanho) filter (where armazenamento = 'banco'), 0)::bigint as no_banco
        from documentos where arquivo_excluido_em is null`,
    sql`select count(*)::int as arquivos, coalesce(sum(tamanho), 0)::bigint as bytes,
               coalesce(sum(tamanho) filter (where armazenamento = 'banco'), 0)::bigint as no_banco
        from agendamento_arquivos where excluido_em is null`,
    sql`select pg_database_size(current_database())::bigint as bytes`,
    sql`select count(*) filter (where status in ('em_tramite', 'reprovada'))::int as abertas,
               count(*) filter (where status in ('finalizada', 'retirada', 'arquivada'))::int as concluidas from notas`,
  ]);
  const arquivos = Number(d.bytes) + Number(a.bytes), noBanco = Number(d.no_banco) + Number(a.no_banco);
  return {
    arquivos: d.arquivos + a.arquivos, bytesArquivos: arquivos, bytesR2: arquivos - noBanco, bytesNoBanco: noBanco,
    bytesBanco: Number(b.bytes), notasAbertas: n.abertas as number, notasConcluidas: n.concluidas as number,
    mediaPorNota: n.abertas ? Number(d.bytes) / n.abertas : 0,
  };
}
