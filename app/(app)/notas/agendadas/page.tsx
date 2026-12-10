import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { entregasAgendadas, type EntregaAgendada } from "@/lib/agendamento";
import { caixasDasNotas, type CaixasNF } from "@/lib/caixas";
import { moeda, numero } from "@/lib/format";
import { Cabecalho, Indicador, Vazio } from "@/components/ui";
import { BotaoImprimir } from "@/components/BotaoImprimir";
import { AbasBusca } from "@/components/AbasBusca";

export const metadata = { title: "NF agendadas — Tramitação de NF" };

const PERIODOS = [7, 15, 30, 60, 90];
const SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

const somarDias = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const br = (d: string) => d.split("-").reverse().join("/");
const diaSemana = (d: string) => SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()];
const qtd = (v: number) => numero(v, Number.isInteger(v) ? 0 : 2);

/** Caixas da entrega: pelo padrão do estoque / volumes da NF; sem isso, as etiquetas de caixa ou o que o fornecedor informou. */
function caixasDe(a: EntregaAgendada, c: CaixasNF | undefined) {
  if (c) return { n: c.n, parcial: c.parcial, fonte: c.detalhe };
  if (a.caixas_etiqueta) return { n: a.caixas_etiqueta, parcial: false, fonte: "Pelas etiquetas de caixa (GS1) enviadas no agendamento" };
  if (a.volumes) return { n: a.volumes, parcial: false, fonte: "Volumes informados pelo fornecedor no agendamento" };
  return null;
}

export default async function NfAgendadas({ searchParams }: PageProps<"/notas/agendadas">) {
  const u = await exigirUsuario();
  if (u.papel === "empresa") redirect("/agendamentos");
  const sp = await searchParams;
  const um = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const de = /^\d{4}-\d{2}-\d{2}$/.test(um("de")) ? um("de") : hoje;
  const dias = PERIODOS.includes(Number(um("dias"))) ? Number(um("dias")) : 30;
  const ate = somarDias(de, dias - 1);
  const busca = um("q").trim().toLowerCase();

  let lista: EntregaAgendada[] = [...await entregasAgendadas({ de, ate, atrasadas: de <= hoje })];
  if (busca) lista = lista.filter((a) => `${a.empresa_nome} ${a.empresa_cnpj} ${a.numero_nf} ${a.oc ?? ""} ${a.codigo}`.toLowerCase().includes(busca));
  const caixasNF = await caixasDasNotas(lista.map((a) => a.nota_id).filter((x): x is number => !!x));

  const linhas = lista.map((a) => {
    const itens = a.itens ?? [];
    return { a, cx: caixasDe(a, a.nota_id ? caixasNF.get(a.nota_id) : undefined), itens, qtdTotal: itens.reduce((s, i) => s + (Number(i.qtd) || 0), 0) };
  });
  type Linha = (typeof linhas)[number];
  const atrasadas = linhas.filter((l) => l.a.data! < hoje);
  const porDia = new Map<string, Linha[]>();
  for (const l of linhas) if (l.a.data! >= hoje || de > hoje) porDia.set(l.a.data!, [...(porDia.get(l.a.data!) ?? []), l]);

  const soma = (ls: Linha[]) => ({
    nf: ls.length,
    caixas: ls.reduce((s, l) => s + (l.cx?.n ?? 0), 0),
    semCaixas: ls.filter((l) => !l.cx).length,
    parcial: ls.some((l) => l.cx?.parcial),
    valor: ls.reduce((s, l) => s + (Number(l.a.valor) || 0), 0),
  });
  const total = soma(linhas.filter((l) => l.a.data! >= hoje));
  const deHoje = soma(porDia.get(hoje) ?? []);
  const semana = soma(linhas.filter((l) => l.a.data! >= hoje && l.a.data! <= somarDias(hoje, 6)));
  const rotuloCaixas = (s: ReturnType<typeof soma>) => `${numero(s.caixas)}${s.parcial || s.semCaixas ? "+" : ""}`;

  const blocoDia = (dia: string, ls: Linha[], titulo: string, alerta = false) => {
    const s = soma(ls);
    const ehHoje = dia === hoje;
    return (
      <section id={`dia-${dia}`} className={`cartao scroll-mt-4 overflow-hidden break-inside-avoid ${ehHoje ? "ring-2 ring-emerald-300" : alerta ? "ring-2 ring-red-200" : ""}`}>
        <header className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 ${ehHoje ? "bg-emerald-50" : alerta ? "bg-red-50" : "bg-slate-50"}`}>
          <h2 className="text-base font-semibold text-slate-900">{titulo}</h2>
          <p className="text-sm text-slate-600">
            <strong className="text-slate-900">{s.nf}</strong> NF · <strong className="text-slate-900">{rotuloCaixas(s)}</strong> caixa(s){s.valor > 0 && <> · {moeda(s.valor)}</>}
          </p>
        </header>
        <div className="overflow-x-auto">
          <table className="tabela min-w-[64rem] table-fixed text-sm">
            <colgroup><col className="w-28" /><col /><col className="w-36" /><col className="w-24" /><col className="w-52" /><col className="w-32" /><col className="w-24" /><col className="w-28" /></colgroup>
            <thead><tr><th>Horário</th><th>Fornecedor</th><th>NF</th><th>OC</th><th>Itens</th><th className="text-right">Valor</th><th className="text-right">Caixas</th><th>Etiquetas</th></tr></thead>
            <tbody>
              {ls.map(({ a, cx, itens, qtdTotal }) => (
                <tr key={a.id} className="align-top">
                  <td className="whitespace-nowrap font-semibold tabular-nums">{a.inicio}–{a.fim}{alerta && <span className="block text-xs font-normal text-red-700">{br(a.data!)}</span>}</td>
                  <td className="break-words">
                    {a.emit_nome ?? a.empresa_nome}
                    <span className="block font-mono text-[11px] text-slate-400">{a.empresa_cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")}</span>
                  </td>
                  <td className="whitespace-nowrap">
                    <span className="font-semibold">{a.numero_nf}</span>{a.serie && <span className="text-xs text-slate-500"> série {a.serie}</span>}
                    {a.data_emissao && <span className="block text-xs text-slate-500">emitida {br(a.data_emissao)}</span>}
                    <span className="mt-0.5 flex gap-2 text-xs print:hidden">
                      <Link href={`/agendamentos/${a.id}`} className="font-mono text-marinha hover:underline">{a.codigo}</Link>
                      {a.nota_id && <Link href={`/notas/${a.nota_id}`} className="text-marinha hover:underline">ver NF</Link>}
                    </span>
                  </td>
                  <td className="whitespace-nowrap">{a.oc ?? "—"}{a.primeira_entrega && <span className="block text-[11px] font-semibold text-violet-700">1ª entrega da OC</span>}</td>
                  <td>
                    {itens.length ? (
                      <details>
                        <summary className="cursor-pointer text-slate-700">{itens.length} item(ns) · {qtd(qtdTotal)} {new Set(itens.map((i) => i.un)).size === 1 ? itens[0].un : "un. diversas"}</summary>
                        <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                          {itens.map((i) => <li key={i.n}><span className="tabular-nums">{qtd(Number(i.qtd) || 0)} {i.un}</span> — {i.descricao}</li>)}
                        </ul>
                      </details>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">{a.valor ? moeda(a.valor) : "—"}</td>
                  <td className="whitespace-nowrap text-right" title={cx?.fonte}>
                    {cx ? <span className="text-base font-bold tabular-nums">{numero(cx.n)}{cx.parcial && "+"}</span> : <span className="text-slate-400">?</span>}
                    {a.volumes && cx && a.volumes !== cx.n && <span className="block text-[11px] text-slate-500">fornecedor: {numero(a.volumes)}</span>}
                    {!!a.caixas_etiqueta && cx && a.caixas_etiqueta !== cx.n && <span className="block text-[11px] text-slate-500">etiquetas: {numero(a.caixas_etiqueta)}</span>}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {a.etiquetas_verificadas === true ? <span className="text-emerald-700">✔ conforme</span>
                      : a.etiquetas_verificadas === false ? <span className="text-red-700">✖ com problemas</span>
                      : <span className="text-amber-700">não verificadas</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  const dias_ = [...porDia.keys()].sort();
  const tituloDia = (d: string) => `${d === hoje ? "Hoje · " : d === somarDias(hoje, 1) ? "Amanhã · " : ""}${diaSemana(d)}, ${br(d)}`;

  return (
    <div className="space-y-4">
      <Cabecalho titulo="NF agendadas" descricao="Entregas confirmadas pelo Depósito, separadas pelo dia em que chegam: quantidade de caixas, dados da NF e horário. A NF entra no trâmite quando o Pré-Recebimento confirma a chegada (Minha fila).">
        <div className="flex flex-wrap gap-2 print:hidden">
          <Link href="/agendamentos/calendario" className="botao-sec">Calendário</Link>
          <BotaoImprimir />
        </div>
      </Cabecalho>
      <div className="print:hidden"><AbasBusca atual="agendadas" /></div>

      <form className="cartao flex flex-wrap items-end gap-3 p-4 print:hidden" action="/notas/agendadas">
        <label><span className="rotulo">A partir de</span><input type="date" name="de" defaultValue={de} className="campo" /></label>
        <label>
          <span className="rotulo">Período</span>
          <select name="dias" defaultValue={String(dias)} className="campo">{PERIODOS.map((p) => <option key={p} value={p}>Próximos {p} dias</option>)}</select>
        </label>
        <label className="min-w-56 flex-1"><span className="rotulo">Buscar</span><input name="q" defaultValue={um("q")} className="campo" placeholder="Fornecedor, CNPJ, NF, OC ou código" /></label>
        <button className="botao">Filtrar</button>
        <Link href="/notas/agendadas" className="botao-sec">Limpar</Link>
      </form>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador titulo="Chegam hoje" valor={`${deHoje.nf} NF`} detalhe={`${rotuloCaixas(deHoje)} caixa(s)`} cor={deHoje.nf ? "text-emerald-700" : undefined} />
        <Indicador titulo="Próximos 7 dias" valor={`${semana.nf} NF`} detalhe={`${rotuloCaixas(semana)} caixa(s)`} />
        <Indicador titulo={`No período (até ${br(ate)})`} valor={`${total.nf} NF`} detalhe={`${rotuloCaixas(total)} caixa(s) · ${moeda(total.valor)}`} />
        <Indicador titulo="Data já passou e não chegaram" valor={atrasadas.length} cor={atrasadas.length ? "text-red-600" : "text-emerald-600"} />
      </div>

      {/* atalhos: um por dia, para ver de relance a separação por dia de entrega */}
      {dias_.length > 0 && (
        <nav className="flex gap-2 overflow-x-auto pb-1 print:hidden" aria-label="Dias de entrega">
          {atrasadas.length > 0 && (
            <a href="#atrasadas" className="shrink-0 rounded-lg bg-red-50 px-3 py-2 text-center ring-1 ring-red-200 hover:bg-red-100">
              <span className="block text-[11px] font-semibold uppercase text-red-700">Atrasadas</span>
              <span className="block text-sm font-bold text-red-800">{atrasadas.length} NF</span>
            </a>
          )}
          {dias_.map((d) => {
            const s = soma(porDia.get(d)!);
            return (
              <a key={d} href={`#dia-${d}`} className={`shrink-0 rounded-lg px-3 py-2 text-center ring-1 hover:bg-slate-50 ${d === hoje ? "bg-emerald-50 ring-emerald-300" : "bg-white ring-slate-200"}`}>
                <span className="block text-[11px] font-semibold uppercase text-slate-500">{d === hoje ? "Hoje" : diaSemana(d).slice(0, 3)} {br(d).slice(0, 5)}</span>
                <span className="block text-sm font-bold text-slate-900">{s.nf} NF</span>
                <span className="block text-[11px] text-slate-500">{rotuloCaixas(s)} cx</span>
              </a>
            );
          })}
        </nav>
      )}

      {atrasadas.length > 0 && (
        <div id="atrasadas" className="scroll-mt-4">
          {blocoDia("atrasadas", atrasadas, "Data já passou e ainda não chegaram (confirme a chegada ou registre que não compareceu)", true)}
        </div>
      )}

      {!dias_.length && !atrasadas.length ? (
        <Vazio>Nenhuma entrega confirmada entre {br(de)} e {br(ate)}{busca ? " com essa busca" : ""}.</Vazio>
      ) : (
        dias_.map((d) => <div key={d}>{blocoDia(d, porDia.get(d)!, tituloDia(d))}</div>)
      )}

      <p className="text-xs text-slate-500">
        Caixas: pelo padrão do estoque (CXP de cada item) ou pelos volumes informados na NF; sem isso, pelas etiquetas de caixa enviadas ou pelo que o fornecedor informou.
        “+” indica que parte dos itens não tem caixa-padrão no estoque (o total real é maior). Passe o mouse sobre o número para ver de onde veio.
      </p>
    </div>
  );
}
