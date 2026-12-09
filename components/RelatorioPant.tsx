import Link from "next/link";
import type { ExcluidaPant, NfPant } from "@/lib/pant";
import { data, moeda } from "@/lib/format";
import { FormAcao } from "./FormAcao";
import { acaoAjustarPant } from "@/app/acoes/pant";

const ok = (r: string | null) => (r === "Reprovado" ? "font-semibold text-red-700" : "text-slate-600");

function Decisao({ titulo, d }: { titulo: string; d: { decisao: string; observacao: string; em: Date } | null }) {
  if (!d) return <p className="text-xs text-slate-400">{titulo}: sem decisão assinada</p>;
  return (
    <p className="text-xs text-slate-700">
      <span className="font-semibold">{titulo}:</span> <span className="font-semibold text-emerald-700">{d.decisao}</span> <span className="text-slate-400">({data(d.em)})</span>
      {d.observacao && <span className="mt-0.5 block whitespace-pre-wrap text-slate-600">“{d.observacao}”</span>}
    </p>
  );
}

/** Mini formulário de ajuste (retirar / desfazer) numa linha da lista. */
function Ajuste({ notaId, mes, acao, rotulo, pedeObs }: { notaId: number; mes: string; acao: "retirar" | "desfazer"; rotulo: string; pedeObs: boolean }) {
  if (!pedeObs)
    return (
      <FormAcao acao={acaoAjustarPant} botao={rotulo} className="print:hidden" classeBotao="text-xs font-medium text-marinha underline cursor-pointer">
        <input type="hidden" name="nota_id" value={notaId} /><input type="hidden" name="mes" value={mes} /><input type="hidden" name="acao" value={acao} />
      </FormAcao>
    );
  return (
    <details className="print:hidden">
      <summary className="cursor-pointer text-xs font-medium text-red-600 underline">{rotulo}</summary>
      <FormAcao acao={acaoAjustarPant} botao="Retirar" className="mt-1 space-y-1" classeBotao="botao-sec h-8 px-2 text-xs">
        <input type="hidden" name="nota_id" value={notaId} /><input type="hidden" name="mes" value={mes} /><input type="hidden" name="acao" value={acao} />
        <input name="observacao" required minLength={5} maxLength={500} className="campo h-8 w-56 text-xs" placeholder="Por que não gera PANT?" />
      </FormAcao>
    </details>
  );
}

/** Relatório mensal: NF reprovadas pela Perícia e aprovadas pela Técnica e pelo Diretor, que subsidiam uma PANT. */
export function RelatorioPant({ mes, lista, excluidas, ajusta }: { mes: string; lista: NfPant[]; excluidas: ExcluidaPant[]; ajusta: boolean }) {
  return (
    <div className="cartao overflow-x-auto" id="pant">
      <div className="px-5 pt-5">
        <h2 className="text-[15px] font-semibold text-slate-900">NF que subsidiam PANT (Proposta de Alteração de Norma Técnica) <span className="font-normal text-slate-400">({lista.length})</span></h2>
        <p className="mt-0.5 text-xs text-slate-500">
          NF reprovadas pela Perícia e aprovadas pela Técnica e pelo Diretor, pela data da resolução do Diretor. Os comentários do parecer orientam a PANT.
          {ajusta && " A Técnica e o administrador geral podem incluir uma NF na lista do mês ou retirá-la."}
        </p>
      </div>
      <table className="tabela mt-3">
        <thead><tr><th>NF</th><th>Perícia</th><th className="min-w-72">Parecer da Técnica e resolução do Diretor</th>{ajusta && <th className="print:hidden" />}</tr></thead>
        <tbody>
          {lista.length === 0 && <tr><td colSpan={ajusta ? 4 : 3} className="text-center text-slate-500">Nenhuma NF neste mês.</td></tr>}
          {lista.map((n) => (
            <tr key={n.id} className="align-top">
              <td className="min-w-40">
                <Link href={`/notas/${n.id}`} className="font-semibold text-marinha hover:underline">{n.numero}</Link>
                <span className="block text-xs text-slate-700">{n.emit_nome}</span>
                <span className="block text-xs text-slate-500">{n.oc ? `OC ${n.oc} · ` : ""}{moeda(n.valor)}</span>
                {n.pericia.protocolo && <span className="block text-xs text-slate-500">Parecer {n.pericia.protocolo}</span>}
                {n.manual && <span className="mt-1 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-900 ring-1 ring-amber-200">incluída por {n.ajuste?.por}</span>}
              </td>
              <td className="min-w-48 text-xs">
                <p>Visual: <span className={ok(n.pericia.visual)}>{n.pericia.visual ?? "—"}</span></p>
                <p>Laboratorial: <span className={ok(n.pericia.laboratorial)}>{n.pericia.laboratorial ?? "—"}</span></p>
                {n.pericia.obs_visual && <p className="mt-1 whitespace-pre-wrap text-slate-600">{n.pericia.obs_visual}</p>}
                {n.pericia.obs_laboratorial && <p className="mt-1 whitespace-pre-wrap text-slate-600">{n.pericia.obs_laboratorial}</p>}
              </td>
              <td className="space-y-1.5">
                <Decisao titulo="Técnica" d={n.tecnica} />
                <Decisao titulo="Diretor" d={n.diretor} />
                {n.manual && n.ajuste?.observacao && <p className="text-xs text-amber-900"><span className="font-semibold">Observação da inclusão:</span> {n.ajuste.observacao}</p>}
              </td>
              {ajusta && (
                <td className="whitespace-nowrap print:hidden">
                  {n.manual ? <Ajuste notaId={n.id} mes={mes} acao="desfazer" rotulo="desfazer inclusão" pedeObs={false} />
                    : <Ajuste notaId={n.id} mes={mes} acao="retirar" rotulo="retirar da lista" pedeObs />}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {ajusta && (
        <div className="space-y-3 border-t border-slate-100 px-5 py-4 print:hidden">
          <FormAcao acao={acaoAjustarPant} botao="Incluir na lista deste mês" className="flex flex-wrap items-end gap-2 [&>p]:order-last [&>p]:basis-full" classeBotao="botao-sec">
            <input type="hidden" name="acao" value="incluir" /><input type="hidden" name="mes" value={mes} />
            <label className="w-32"><span className="rotulo">NF nº</span><input name="numero" required className="campo" inputMode="numeric" /></label>
            <label className="min-w-64 flex-1"><span className="rotulo">O que a PANT deve tratar</span><input name="observacao" required minLength={5} maxLength={500} className="campo" /></label>
          </FormAcao>
          {excluidas.length > 0 && (
            <div className="text-xs text-slate-600">
              <p className="font-semibold">Retiradas da lista neste mês</p>
              <ul className="mt-1 space-y-1">
                {excluidas.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/notas/${x.id}`} className="font-semibold text-marinha hover:underline">{x.numero}</Link> {x.emit_nome} — {x.por}, {data(x.em)}: {x.observacao}
                    <Ajuste notaId={x.id} mes={mes} acao="desfazer" rotulo="desfazer" pedeObs={false} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
