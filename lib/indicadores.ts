import "server-only";
import { sql } from "./db";

/**
 * Indicadores de desempenho da Divisão Técnica (os mesmos apresentados na reunião mensal), calculados direto do trâmite:
 *  - Tempo de Perícia de Material: dias na etapa Perícia, por NF cuja perícia terminou no mês, e o resultado visual do parecer;
 *  - Tempo de Arrecadação: dias do recebimento até a finalização, das NF finalizadas no mês;
 *  - NF em Perícia e em Contagem hoje, com os dias na etapa e o total;
 *  - Tempo das NF em cada setor, mês a mês;
 *  - Acompanhamento das NF reprovadas e dos Mapas de devolução.
 */

const TZ = "America/Sao_Paulo";

export type Meta = { otimo: number; bom: number };
export const METAS = {
  pericia: { otimo: 3, bom: 5 } as Meta,       // dias
  arrecadacao: { otimo: 30, bom: 40 } as Meta, // dias
  naEtapa: { otimo: 10, bom: 15 } as Meta,     // dias de uma NF parada em Perícia ou Contagem
};
export type Classe = "Ótimo" | "Bom" | "Insatisfatório";
export const classificar = (v: number | null, m: Meta): Classe | null => (v === null ? null : v <= m.otimo ? "Ótimo" : v <= m.bom ? "Bom" : "Insatisfatório");

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const somaMes = (ym: string, n: number) => {
  const [a, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Etapas ativas pelo nome (o caminho é configurável; a Perícia e a Contagem são achadas pelo nome). */
async function etapasChave() {
  const etapas = await sql<{ id: number; nome: string; ordem: number }[]>`select id, nome, ordem from etapas where ativo order by ordem`;
  const achar = (re: RegExp) => etapas.find((e) => re.test(e.nome.normalize("NFD").replace(/[̀-ͯ]/g, "")))?.id ?? null;
  return { etapas, pericia: achar(/^per[ií]?cia/i), contagem: achar(/contagem/i) };
}

export type MesIndicador = {
  mes: string;
  pericia: number | null; pericias: number; aprovadas: number; aceitaveis: number; reprovadas: number; semParecer: number;
  arrecadacao: number | null; finalizadas: number;
};
export type MesSetores = { mes: string; total: number | null; etapas: Record<number, number | null> };
export type NfParada = { id: number; numero: string; emit_nome: string; dias_etapa: number; dias_total: number };
export type NfReprovada = {
  id: number; numero: string; emit_nome: string; status: string; etapa: string | null; reprovada_em: Date; motivo: string | null;
  retirada_em: Date | null; itens: { descricao: string; qtd: number; un: string }[];
};
export type Mapa = { id: number; numero: string; cam: string; status: string; etapa: string | null; ano: string; recebida_em: Date; concluida_em: Date | null };

export async function indicadoresTecnica(mes: string) {
  const { etapas, pericia, contagem } = await etapasChave();
  const anoIni = `${mes.slice(0, 4)}-01`, ini12 = somaMes(mes, -11);
  const desde = anoIni < ini12 ? anoIni : ini12; // janela que cobre o ano do mês escolhido e os últimos 12 meses
  const ini = sql`(${desde + "-01"}::date)::timestamp at time zone ${TZ}`;
  const fim = sql`((${mes + "-01"}::date + interval '1 month'))::timestamp at time zone ${TZ}`;
  const iniMes = sql`(${mes + "-01"}::date)::timestamp at time zone ${TZ}`;
  const pid = pericia ?? -1, cid = contagem ?? -1;

  const [passagens, finalizadas, paradas, reprovadas, mapas] = await Promise.all([
    // permanências que terminaram na janela: média por etapa/mês e, na Perícia, o tempo por NF com o resultado visual do parecer
    sql`with p as materialized (
          select nota_id, etapa_id, extract(epoch from (saida - entrada)) / 86400 as d, to_char(saida at time zone ${TZ}, 'YYYY-MM') as mes
          from permanencias_nf where status = 'em_tramite' and etapa_id is not null and saida >= ${ini} and saida < ${fim}),
        per as (select nota_id, mes, sum(d) as d from p where etapa_id = ${pid} group by nota_id, mes)
        select 'etapa' as tipo, etapa_id, mes, count(*)::int as n, avg(d) as media, 0 as aprovadas, 0 as aceitaveis, 0 as reprovadas, 0 as sem
        from p group by etapa_id, mes
        union all
        select 'pericia', ${pid}::int, per.mes, count(*)::int, avg(per.d),
               count(*) filter (where l.v = 'Aprovado')::int, count(*) filter (where l.v = 'Aceitável')::int,
               count(*) filter (where l.v = 'Reprovado')::int, count(*) filter (where l.v is null)::int
        from per left join lateral (
          select dados->'formulario'->>'resultado_visual' as v from laudos where laudos.nota_id = per.nota_id order by criado_em desc limit 1) l on true
        group by per.mes`,
    sql`select to_char(concluida_em at time zone ${TZ}, 'YYYY-MM') as mes, count(*)::int as n,
               avg(extract(epoch from (concluida_em - recebida_em)) / 86400) as media
        from notas_nf where status = 'finalizada' and concluida_em >= ${ini} and concluida_em < ${fim} group by 1`,
    sql`select id, numero, emit_nome, etapa_id,
               floor(extract(epoch from (now() - etapa_desde)) / 86400)::int as dias_etapa,
               floor(extract(epoch from (now() - recebida_em)) / 86400)::int as dias_total
        from notas_nf where status = 'em_tramite' and etapa_id in (${pid}, ${cid}) order by etapa_desde, numero`,
    // reprovadas no mês e as de meses anteriores que ainda aguardam a retirada pelo fornecedor
    sql`select n.id, n.numero, n.emit_nome, n.status, e.nome as etapa, r.criado_em as reprovada_em, r.texto as motivo,
               case when n.status = 'retirada' then n.concluida_em end as retirada_em, n.itens
        from notas_nf n
        join lateral (select criado_em, texto from eventos ev where ev.nota_id = n.id and ev.tipo = 'reprovacao'
                      order by criado_em desc limit 1) r on true
        left join etapas e on e.id = n.etapa_id
        where (r.criado_em >= ${iniMes} and r.criado_em < ${fim}) or (n.status = 'reprovada' and r.criado_em < ${fim})
        order by r.criado_em, n.numero`,
    sql`select n.id, n.numero, n.emit_nome as cam, n.status, e.nome as etapa, n.recebida_em, n.concluida_em,
               to_char(coalesce(n.data_emissao, n.recebida_em) at time zone ${TZ}, 'YYYY') as ano
        from notas n left join etapas e on e.id = n.etapa_id where n.categoria = 'mapa' and n.recebida_em < ${fim}`,
  ]);

  // ---- série mensal dos dois indicadores (janeiro até o mês escolhido)
  const meses: string[] = [];
  for (let m = anoIni; m <= mes; m = somaMes(m, 1)) meses.push(m);
  const perMes = new Map(passagens.filter((r) => r.tipo === "pericia").map((r) => [r.mes as string, r]));
  const finMes = new Map(finalizadas.map((r) => [r.mes as string, r]));
  const serie: MesIndicador[] = meses.map((m) => {
    const p = perMes.get(m), f = finMes.get(m);
    return {
      mes: m, pericia: p ? num(p.media) : null, pericias: p?.n ?? 0, aprovadas: p?.aprovadas ?? 0, aceitaveis: p?.aceitaveis ?? 0,
      reprovadas: p?.reprovadas ?? 0, semParecer: p?.sem ?? 0, arrecadacao: f ? num(f.media) : null, finalizadas: f?.n ?? 0,
    };
  });
  const mediaDe = (vs: (number | null)[]) => { const ok = vs.filter((v): v is number => v !== null); return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null; };
  const media = {
    pericia: mediaDe(serie.map((s) => s.pericia)), pericias: serie.reduce((a, s) => a + s.pericias, 0) / serie.length,
    arrecadacao: mediaDe(serie.map((s) => s.arrecadacao)), finalizadas: serie.reduce((a, s) => a + s.finalizadas, 0) / serie.length,
  };

  // ---- tempo nos setores, últimos 12 meses
  const meses12: string[] = [];
  for (let m = ini12; m <= mes; m = somaMes(m, 1)) meses12.push(m);
  const porEtapaMes = new Map(passagens.filter((r) => r.tipo === "etapa").map((r) => [`${r.etapa_id}|${r.mes}`, num(r.media)]));
  const comDados = new Set(passagens.filter((r) => r.tipo === "etapa").map((r) => r.etapa_id as number));
  const setores = etapas.map((e, i) => ({ id: e.id, nome: e.nome, cor: i })).filter((e) => comDados.has(e.id)); // cor: posição fixa no caminho
  const serieSetores: MesSetores[] = meses12.map((m) => ({
    mes: m, total: finMes.has(m) ? num(finMes.get(m)!.media) : null,
    etapas: Object.fromEntries(setores.map((s) => [s.id, porEtapaMes.get(`${s.id}|${m}`) ?? null])),
  }));

  // ---- NF paradas hoje
  const parada = (r: (typeof paradas)[number]): NfParada => ({ id: r.id, numero: r.numero, emit_nome: r.emit_nome, dias_etapa: r.dias_etapa, dias_total: r.dias_total });
  const emPericia = paradas.filter((r) => r.etapa_id === pericia).map(parada).sort((a, b) => b.dias_etapa - a.dias_etapa || b.dias_total - a.dias_total);
  const emContagem = paradas.filter((r) => r.etapa_id === contagem).map(parada).sort((a, b) => b.dias_etapa - a.dias_etapa || b.dias_total - a.dias_total);

  // ---- reprovadas
  const listaReprovadas: NfReprovada[] = reprovadas.map((r) => ({
    id: r.id, numero: r.numero, emit_nome: r.emit_nome, status: r.status, etapa: r.etapa, reprovada_em: r.reprovada_em, motivo: r.motivo,
    retirada_em: r.retirada_em,
    itens: Array.isArray(r.itens) ? r.itens.map((i: { descricao?: string; qtd?: number; un?: string }) => ({ descricao: String(i.descricao ?? ""), qtd: Number(i.qtd ?? 0), un: String(i.un ?? "") })) : [],
  }));

  return {
    mes, etapaPericia: pericia, etapaContagem: contagem,
    atual: serie[serie.length - 1], serie, media,
    setores, serieSetores, emPericia, emContagem,
    reprovadas: listaReprovadas,
    mapas: resumoMapas(mapas as unknown as Mapa[], mes),
  };
}

const SITUACAO: Record<string, string> = { reprovada: "Reprovado", finalizada: "Finalizado", retirada: "Retirado", arquivada: "Arquivado" };

/** Mapas de devolução: por ano, por CAM (finalizados até o fim do mês anterior e do mês escolhido) e pela situação de hoje. */
function resumoMapas(mapas: Mapa[], mes: string) {
  const iniMes = new Date(`${mes}-01T00:00:00-03:00`);
  const fimMes = new Date(`${somaMes(mes, 1)}-01T00:00:00-03:00`);
  const fin = (m: Mapa, ate: Date) => m.status === "finalizada" && !!m.concluida_em && new Date(m.concluida_em) < ate;
  const agrupar = (chave: (m: Mapa) => string) => {
    const g = new Map<string, { chave: string; total: number; finAnterior: number; finMes: number }>();
    for (const m of mapas) {
      const k = chave(m);
      const l = g.get(k) ?? { chave: k, total: 0, finAnterior: 0, finMes: 0 };
      l.total++;
      if (fin(m, iniMes)) l.finAnterior++;
      if (fin(m, fimMes)) l.finMes++;
      g.set(k, l);
    }
    return [...g.values()];
  };
  const porAno = agrupar((m) => m.ano).sort((a, b) => a.chave.localeCompare(b.chave));
  const porCam = agrupar((m) => m.cam.trim().toUpperCase()).sort((a, b) => b.total - a.total || a.chave.localeCompare(b.chave));
  const sit = new Map<string, number>();
  for (const m of mapas) {
    const k = m.status === "em_tramite" ? (m.etapa ?? "Em trâmite") : (SITUACAO[m.status] ?? m.status);
    sit.set(k, (sit.get(k) ?? 0) + 1);
  }
  const porSituacao = [...sit.entries()].map(([situacao, qtd]) => ({ situacao, qtd }))
    .sort((a, b) => (a.situacao === "Finalizado" ? 1 : 0) - (b.situacao === "Finalizado" ? 1 : 0) || b.qtd - a.qtd);
  return { total: mapas.length, mesAnterior: somaMes(mes, -1), porAno, porCam, porSituacao };
}
