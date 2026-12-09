import Link from "next/link";
import type { ReactNode } from "react";
import { classificar, METAS, type Classe, type Meta, type NfParada, type NfReprovada, type indicadoresTecnica } from "@/lib/indicadores";
import { data, nomeMes } from "@/lib/format";
import { CATEGORICAS, COR, COR_OUTROS, Legenda, Linhas } from "./graficos";

type Dados = Awaited<ReturnType<typeof indicadoresTecnica>>;

const n = (v: number | null, casas = 2) => (v === null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }));
const pct = (parte: number, total: number) => (total ? `${Math.round((parte / total) * 1000) / 10}%`.replace(".", ",") : "—");
const mesCurto = (ym: string) => `${["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"][Number(ym.slice(5, 7)) - 1]}${ym.slice(2, 4)}`;

const ESTILO: Record<Classe, string> = {
  "Ótimo": "bg-emerald-50 text-emerald-800 ring-emerald-200",
  "Bom": "bg-sky-50 text-sky-800 ring-sky-200",
  "Insatisfatório": "bg-red-50 text-red-700 ring-red-200",
};
const ICONE: Record<Classe, string> = { "Ótimo": "✓", "Bom": "●", "Insatisfatório": "▲" };

/** Classificação pela meta: sempre com o texto (nunca só a cor). */
export function Classificacao({ c }: { c: Classe | null }) {
  if (!c) return <span className="text-xs text-slate-400">sem dado</span>;
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${ESTILO[c]}`}><span aria-hidden>{ICONE[c]}</span>{c}</span>;
}

const textoMeta = (m: Meta) => `Ótimo até ${m.otimo} dias · Bom até ${m.bom} dias · Insatisfatório acima de ${m.bom} dias`;

function Cartao({ titulo, children, className = "" }: { titulo: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`cartao overflow-x-auto break-inside-avoid ${className}`}>
      <h2 className="px-5 pt-5 text-[15px] font-semibold text-slate-900">{titulo}</h2>
      {children}
    </div>
  );
}

function FichaIndicador({ titulo, forma, meta, valor, classe, children }: {
  titulo: string; forma: string; meta: Meta; valor: string; classe: Classe | null; children?: ReactNode;
}) {
  return (
    <div className="cartao break-inside-avoid px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-[15px] font-semibold text-slate-900">{titulo}</p>
        <Classificacao c={classe} />
      </div>
      <p className="mt-2 text-[30px] font-semibold leading-tight tracking-tight tabular-nums text-slate-900">{valor} <span className="text-base font-medium text-slate-500">dias</span></p>
      <dl className="mt-2 space-y-1 text-xs text-slate-600">
        <div><dt className="inline font-medium text-slate-700">Forma de apurar: </dt><dd className="inline">{forma}</dd></div>
        <div><dt className="inline font-medium text-slate-700">Metas: </dt><dd className="inline">{textoMeta(meta)}</dd></div>
        <div><dt className="inline font-medium text-slate-700">Periodicidade: </dt><dd className="inline">mensal</dd></div>
      </dl>
      {children}
    </div>
  );
}

/** Indicadores de desempenho da Divisão Técnica: fichas do mês e a série de janeiro até o mês escolhido. */
export function IndicadoresDesempenho({ d }: { d: Dados }) {
  const a = d.atual;
  const aprov = a.aprovadas + a.aceitaveis, comParecer = aprov + a.reprovadas;
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold text-slate-900">Indicadores de desempenho — Divisão Técnica</h2>
      <div className="grid gap-3 lg:grid-cols-2">
        {d.etapaPericia !== null && (
          <FichaIndicador titulo="Tempo de Perícia de Material" valor={n(a.pericia)} classe={classificar(a.pericia, METAS.pericia)} meta={METAS.pericia}
            forma="tempo médio, em dias, entre a entrada da NF na Perícia e a sua saída para a etapa seguinte (NF com a perícia concluída no mês).">
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center">
              <div><p className="text-[11px] font-medium uppercase text-slate-500">Perícias visuais aprovadas</p><p className="text-lg font-semibold tabular-nums text-slate-900">{pct(aprov, comParecer)}</p></div>
              <div><p className="text-[11px] font-medium uppercase text-slate-500">Perícias visuais reprovadas</p><p className={`text-lg font-semibold tabular-nums ${a.reprovadas ? "text-red-700" : "text-slate-900"}`}>{pct(a.reprovadas, comParecer)}</p></div>
              <div><p className="text-[11px] font-medium uppercase text-slate-500">Total de perícias</p><p className="text-lg font-semibold tabular-nums text-slate-900">{a.pericias}</p></div>
            </div>
            {(a.aceitaveis > 0 || a.semParecer > 0) && (
              <p className="mt-2 text-[11px] text-slate-500">
                {a.aceitaveis > 0 && <>Aprovadas inclui {a.aceitaveis} com resultado “Aceitável”. </>}
                {a.semParecer > 0 && <>{a.semParecer} NF sem parecer emitido na ferramenta (fora dos percentuais).</>}
              </p>
            )}
          </FichaIndicador>
        )}
        <FichaIndicador titulo="Tempo de Arrecadação" valor={n(a.arrecadacao, 1)} classe={classificar(a.arrecadacao, METAS.arrecadacao)} meta={METAS.arrecadacao}
          forma="tempo médio, em dias, entre a entrada da NF na ferramenta (Pré-Recebimento) e a sua finalização pelo Controle (NF finalizadas no mês).">
          <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">NF finalizadas no mês: <span className="font-semibold tabular-nums text-slate-900">{a.finalizadas}</span></p>
        </FichaIndicador>
      </div>

      <Cartao titulo={`Indicadores apurados em ${d.mes.slice(0, 4)}`}>
        <table className="tabela mt-3">
          <thead>
            <tr>
              <th>Mês</th>
              {d.etapaPericia !== null && <><th>Tempo de perícia</th><th>Perícias realizadas</th><th>% visual reprovada</th></>}
              <th>Tempo de arrecadação</th><th>NF finalizadas</th>
            </tr>
          </thead>
          <tbody>
            {d.serie.map((s) => (
              <tr key={s.mes} className={s.mes === d.mes ? "!bg-blue-50" : ""}>
                <td className="whitespace-nowrap font-medium"><Link href={`/relatorios?mes=${s.mes}`} className="text-marinha hover:underline">{mesCurto(s.mes)}</Link></td>
                {d.etapaPericia !== null && <>
                  <td><span className="inline-flex items-center gap-2 tabular-nums">{n(s.pericia)} <Classificacao c={classificar(s.pericia, METAS.pericia)} /></span></td>
                  <td className="tabular-nums">{s.pericias}</td>
                  <td className="tabular-nums">{pct(s.reprovadas, s.aprovadas + s.aceitaveis + s.reprovadas)}</td>
                </>}
                <td><span className="inline-flex items-center gap-2 tabular-nums">{n(s.arrecadacao, 1)} <Classificacao c={classificar(s.arrecadacao, METAS.arrecadacao)} /></span></td>
                <td className="tabular-nums">{s.finalizadas}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-slate-200 font-semibold">
              <td>Média</td>
              {d.etapaPericia !== null && <><td className="tabular-nums">{n(d.media.pericia)}</td><td className="tabular-nums">{n(d.media.pericias)}</td><td></td></>}
              <td className="tabular-nums">{n(d.media.arrecadacao, 1)}</td><td className="tabular-nums">{n(d.media.finalizadas)}</td>
            </tr>
          </tbody>
        </table>
        <p className="px-5 pb-4 pt-2 text-xs text-slate-500">Média dos tempos = média dos meses com apuração; média das quantidades = total ÷ meses do período.</p>
      </Cartao>
    </section>
  );
}

function TabelaParadas({ titulo, etapa, lista }: { titulo: string; etapa: string; lista: NfParada[] }) {
  return (
    <Cartao titulo={titulo}>
      <p className="px-5 pt-1 text-xs text-slate-500">Situação hoje, {data(new Date())}. Metas pelos dias na etapa: {textoMeta(METAS.naEtapa)}.</p>
      <table className="tabela mt-3">
        <thead><tr><th>NF</th><th>Empresa</th><th>Dias em {etapa}</th><th>Total</th></tr></thead>
        <tbody>
          {lista.length === 0 && <tr><td colSpan={4} className="text-center text-slate-500">Nenhuma NF em {etapa} agora.</td></tr>}
          {lista.map((x) => (
            <tr key={x.id}>
              <td><Link href={`/notas/${x.id}`} className="font-semibold text-marinha hover:underline">{x.numero}</Link></td>
              <td className="max-w-48 truncate" title={x.emit_nome}>{x.emit_nome}</td>
              <td className="whitespace-nowrap"><span className="inline-block w-7 font-medium tabular-nums">{x.dias_etapa}</span><Classificacao c={classificar(x.dias_etapa, METAS.naEtapa)} /></td>
              <td className="tabular-nums">{x.dias_total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lista.length > 0 && (
        <p className="px-5 pb-4 pt-2 text-xs text-slate-500">
          {lista.length} NF · {(["Ótimo", "Bom", "Insatisfatório"] as Classe[]).map((c) => `${c}: ${lista.filter((x) => classificar(x.dias_etapa, METAS.naEtapa) === c).length}`).join(" · ")}
        </p>
      )}
    </Cartao>
  );
}

/** Acompanhamento das NF em Perícia e em Contagem (hoje). */
export function NfParadas({ d }: { d: Dados }) {
  if (d.etapaPericia === null && d.etapaContagem === null) return null;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      {d.etapaPericia !== null && <TabelaParadas titulo="Tempo das NF em Perícia" etapa="Perícia" lista={d.emPericia} />}
      {d.etapaContagem !== null && <TabelaParadas titulo="Tempo das NF em Contagem" etapa="Contagem" lista={d.emContagem} />}
    </div>
  );
}

/** Tempo médio das NF em cada setor, mês a mês (últimos 12 meses), com a tabela dos valores. */
export function TempoSetores({ d }: { d: Dados }) {
  const cor = (i: number) => (i < CATEGORICAS.length ? CATEGORICAS[i] : COR_OUTROS);
  const series = [
    { nome: "Tempo total", cor: COR.serie, grossa: true, tracejada: false, valores: d.serieSetores.map((m) => (m.total === null ? null : Math.round(m.total * 10) / 10)) },
    ...d.setores.map((s) => ({ nome: s.nome, cor: cor(s.cor), grossa: false, tracejada: s.cor >= CATEGORICAS.length,
      valores: d.serieSetores.map((m) => (m.etapas[s.id] === null ? null : Math.round(m.etapas[s.id]! * 10) / 10)) })),
  ];
  return (
    <Cartao titulo="Tempo das NF nos setores (últimos 12 meses)">
      <div className="px-5 pt-3">
        <Legenda itens={series.map((s) => ({ cor: s.cor, nome: s.nome, forma: "linha" as const }))} />
        <div className="mt-2">
          <Linhas rotulos={d.serieSetores.map((m) => mesCurto(m.mes))} series={series} unidade="dias" casas={1} rotuloFinal={false} rotulo="Tempo médio das NF em cada setor por mês" />
        </div>
      </div>
      <table className="tabela mt-2 text-xs">
        <thead><tr><th>Setor</th>{d.serieSetores.map((m) => <th key={m.mes} className="text-right">{mesCurto(m.mes)}</th>)}</tr></thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.nome} className={s.grossa ? "font-semibold" : ""}>
              <td className="whitespace-nowrap"><span className="mr-1.5 inline-block h-0.5 w-3 rounded align-middle" style={{ background: s.cor }} />{s.nome}</td>
              {s.valores.map((v, i) => <td key={i} className="text-right tabular-nums">{n(v, 1)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-5 pb-4 pt-2 text-xs text-slate-500">
        Setor: tempo médio de permanência das NF que saíram da etapa no mês. Tempo total: do recebimento à finalização, das NF finalizadas no mês. “—” = sem movimento.
      </p>
    </Cartao>
  );
}

function situacao(r: NfReprovada) {
  if (r.status === "retirada") return <span className="font-semibold text-slate-800">Retirada pelo fornecedor{r.retirada_em ? ` em ${data(r.retirada_em)}` : ""}.</span>;
  if (r.status === "reprovada") return <span className="font-semibold text-red-700">Aguardando a retirada pelo fornecedor.</span>;
  if (r.status === "em_tramite") return <span className="text-slate-700">Voltou ao trâmite{r.etapa ? ` (${r.etapa})` : ""}.</span>;
  if (r.status === "finalizada") return <span className="text-slate-700">Finalizada.</span>;
  return <span className="text-slate-700">{r.status}</span>;
}

/** Acompanhamento das NF reprovadas: as do mês e as anteriores que ainda aguardam a retirada. */
export function NfReprovadas({ d }: { d: Dados }) {
  const MAX = 3;
  return (
    <Cartao titulo="Acompanhamento de NF reprovadas">
      <p className="px-5 pt-1 text-xs text-slate-500">Reprovadas em {nomeMes(d.mes).toLowerCase()} e as reprovadas antes que ainda aguardam a retirada pelo fornecedor.</p>
      <table className="tabela mt-3">
        <thead><tr><th>Empresa</th><th>NF</th><th>Item</th><th className="text-right">Qtd</th><th>Data da reprovação</th><th>Motivo</th><th>Situação</th></tr></thead>
        <tbody>
          {d.reprovadas.length === 0 && <tr><td colSpan={7} className="text-center text-slate-500">Nenhuma NF reprovada no mês nem aguardando retirada.</td></tr>}
          {d.reprovadas.map((r) => (
            <tr key={r.id} className="align-top">
              <td className="max-w-40">{r.emit_nome}</td>
              <td><Link href={`/notas/${r.id}`} className="font-semibold text-marinha hover:underline">{r.numero}</Link></td>
              <td className="max-w-64 text-xs">
                {r.itens.length === 0 ? "—" : r.itens.slice(0, MAX).map((i, k) => <p key={k} className="line-clamp-2">{i.descricao}</p>)}
                {r.itens.length > MAX && <p className="text-slate-500">+ {r.itens.length - MAX} itens</p>}
              </td>
              <td className="whitespace-nowrap text-right text-xs tabular-nums">
                {r.itens.slice(0, MAX).map((i, k) => <p key={k}>{i.qtd.toLocaleString("pt-BR")} {i.un}</p>)}
              </td>
              <td className="whitespace-nowrap">{data(r.reprovada_em)}</td>
              <td className="max-w-72 whitespace-pre-wrap text-xs text-slate-600">{r.motivo ?? "—"}</td>
              <td className="max-w-48 text-xs">{situacao(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Cartao>
  );
}

type LinhaMapa = { chave: string; total: number; finAnterior: number; finMes: number };
function Linha({ l }: { l: LinhaMapa }) {
  return (
    <tr>
      <td className="font-medium">{l.chave}</td><td className="tabular-nums">{l.total}</td>
      <td className="tabular-nums">{l.finAnterior}</td><td className="tabular-nums">{l.finMes}</td>
      <td className="tabular-nums">{pct(l.finAnterior, l.total)}</td><td className="tabular-nums font-semibold">{pct(l.finMes, l.total)}</td>
    </tr>
  );
}

/** Acompanhamento dos Mapas de devolução dos CAM: por ano, por CAM e pela situação de hoje. */
export function MapasDevolucao({ d }: { d: Dados }) {
  const m = d.mapas;
  if (!m.total) return null;
  const ant = mesCurto(m.mesAnterior), atual = mesCurto(d.mes);
  const soma = (ls: { total: number; finAnterior: number; finMes: number }[]) => ls.reduce((a, l) => ({ chave: "Total", total: a.total + l.total, finAnterior: a.finAnterior + l.finAnterior, finMes: a.finMes + l.finMes }), { chave: "Total", total: 0, finAnterior: 0, finMes: 0 });
  const cab = (primeira: string) => (
    <thead><tr><th>{primeira}</th><th>Quantidade</th><th>Finalizados ({ant})</th><th>Finalizados ({atual})</th><th>% finalizado ({ant})</th><th>% finalizado ({atual})</th></tr></thead>
  );
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold text-slate-900">Acompanhamento de Mapas de devolução</h2>
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="Por ano do mapa" className="lg:col-span-2">
          <table className="tabela mt-3">{cab("Ano")}<tbody>{m.porAno.map((l) => <Linha key={l.chave} l={l} />)}</tbody>
            <tfoot className="border-t-2 border-slate-200 font-semibold"><Linha l={soma(m.porAno)} /></tfoot></table>
        </Cartao>
        <Cartao titulo="Situação hoje">
          <table className="tabela mt-3">
            <thead><tr><th>Situação</th><th>Quantidade</th></tr></thead>
            <tbody>{m.porSituacao.map((s) => <tr key={s.situacao}><td>{s.situacao}</td><td className="tabular-nums">{s.qtd}</td></tr>)}</tbody>
            <tfoot className="border-t-2 border-slate-200 font-semibold"><tr><td>Total</td><td className="tabular-nums">{m.total}</td></tr></tfoot>
          </table>
        </Cartao>
      </div>
      <Cartao titulo="Por CAM">
        <table className="tabela mt-3">{cab("CAM")}<tbody>{m.porCam.map((l) => <Linha key={l.chave} l={l} />)}</tbody></table>
        <p className="px-5 pb-4 pt-2 text-xs text-slate-500">Mapas cadastrados até o fim de {nomeMes(d.mes).toLowerCase()}. Finalizados ({ant}) = finalizados até o fim do mês anterior.</p>
      </Cartao>
    </section>
  );
}
