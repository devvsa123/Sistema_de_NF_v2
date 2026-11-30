import "server-only";
import { sql } from "./db";
import { etapasAtivas } from "./fluxo";

/**
 * Posição da NF na fila (PEPS: quem chegou primeiro ao depósito é atendido primeiro em todas as etapas) e uma
 * previsão de saída do setor atual e de finalização do trâmite.
 *
 * - Setor atual: NF à frente + ela mesma, divididas pela vazão do setor (NF que saíram dele por dia nos últimos 60 dias).
 * - Etapas seguintes: o tempo típico (mediana) que as NF passaram em cada uma nos últimos 180 dias; sem histórico, o prazo da etapa.
 * É uma estimativa: muda com a chegada de NF, devoluções, reprovações e o ritmo de cada setor.
 */

const JANELA_VAZAO = 60;
const JANELA_MEDIANA = 180;

export type EtapaPrevista = { nome: string; dias: number; base: string };
export type PrevisaoNota = {
  etapa: string;
  fila: { posicao: number; total: number; aFrente: number };
  geral: { posicao: number; total: number };
  setor: { dias: number; data: Date; base: string; vazaoSemana: number | null };
  tramite: { dias: number; data: Date; etapas: EtapaPrevista[] };
};

const somarDias = (d: number) => new Date(Date.now() + d * 864e5);

export async function previsaoDaNota(notaId: number): Promise<PrevisaoNota | null> {
  const [n] = await sql`select id, status, categoria, etapa_id, recebida_em, etapa_desde from notas where id = ${notaId}`;
  if (!n || n.status !== "em_tramite" || n.categoria !== "nf" || !n.etapa_id) return null;
  const etapas = await etapasAtivas();
  const i = etapas.findIndex((e) => e.id === n.etapa_id);
  if (i < 0) return null;
  const atual = etapas[i];

  const [[fila], [geral], [vazao], medianas] = await Promise.all([
    sql`select count(*) filter (where (recebida_em, id) < (${n.recebida_em}::timestamptz, ${n.id}::int))::int as a_frente, count(*)::int as total
        from notas where status = 'em_tramite' and categoria = 'nf' and etapa_id = ${atual.id}`,
    sql`select count(*) filter (where (recebida_em, id) <= (${n.recebida_em}::timestamptz, ${n.id}::int))::int as posicao, count(*)::int as total
        from notas where status = 'em_tramite' and categoria = 'nf'`,
    sql`select count(*)::int as saidas from permanencias_nf
        where etapa_id = ${atual.id} and status = 'em_tramite' and saida >= now() - make_interval(days => ${JANELA_VAZAO})`,
    sql<{ etapa_id: number; mediana: number; n: number }[]>`
        select etapa_id, percentile_cont(0.5) within group (order by extract(epoch from (saida - entrada)) / 86400) as mediana, count(*)::int as n
        from permanencias_nf where status = 'em_tramite' and saida is not null and saida >= now() - make_interval(days => ${JANELA_MEDIANA})
        group by etapa_id`,
  ]);
  const mediana = (id: number) => medianas.find((m) => m.etapa_id === id && m.n >= 3);
  const naEtapa = (Date.now() - new Date(n.etapa_desde).getTime()) / 864e5;

  // setor atual: pela vazão (quantas NF o setor despacha por dia) e quantas estão à frente
  const posFila = fila.a_frente + 1;
  let diasSetor: number, baseSetor: string, vazaoSemana: number | null = null;
  if (vazao.saidas >= 3) {
    const porDia = vazao.saidas / JANELA_VAZAO;
    vazaoSemana = porDia * 7;
    diasSetor = posFila / porDia;
    baseSetor = `${posFila === 1 ? "é a próxima da fila" : `${fila.a_frente} NF à frente`}; o setor despachou ${vazao.saidas} NF nos últimos ${JANELA_VAZAO} dias`;
  } else {
    const m = mediana(atual.id);
    diasSetor = Math.max(0.5, (m ? Number(m.mediana) : atual.prazo_dias) - naEtapa);
    baseSetor = m ? "pouca movimentação recente: tempo típico do setor" : "sem histórico suficiente: prazo do setor";
  }

  const seguintes: EtapaPrevista[] = etapas.slice(i + 1).map((e) => {
    const m = mediana(e.id);
    return m ? { nome: e.nome, dias: Number(m.mediana), base: `tempo típico (mediana de ${m.n} NF)` } : { nome: e.nome, dias: e.prazo_dias, base: "prazo do setor (sem histórico)" };
  });
  const diasTramite = diasSetor + seguintes.reduce((s, e) => s + e.dias, 0);
  return {
    etapa: atual.nome,
    fila: { posicao: posFila, total: fila.total, aFrente: fila.a_frente },
    geral: { posicao: geral.posicao, total: geral.total },
    setor: { dias: diasSetor, data: somarDias(diasSetor), base: baseSetor, vazaoSemana },
    tramite: { dias: diasTramite, data: somarDias(diasTramite), etapas: [{ nome: atual.nome, dias: diasSetor, base: "fila atual" }, ...seguintes] },
  };
}
